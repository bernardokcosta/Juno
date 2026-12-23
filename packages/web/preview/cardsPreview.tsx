/**
 * Dev-only table for trying Entorpecido and Alzheimer from both sides.
 * Real engine, real UI, no network: only the hands are arranged. It is not an
 * input of `vite build`, so it never ships.
 */
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { actInRound, JUNO_SPECIAL_FACES, type JunoCard, type JunoCommand, type JunoFace, type JunoRound, type JunoSnapshot } from '@juno/engine';
import i18n from '../src/i18n';
import '../src/index.css';
import { JunoSounds } from '../src/components/games/JunoSounds';
import { JunoTable } from '../src/components/games/JunoTable';
import { useJunoStore } from '../src/stores/junoStore';
import { useJunoPreferences } from '../src/stores/junoPreferences';
import { StandaloneHostTransport, type P2PNetworkAdapter } from '../src/transport/standaloneP2P';

type TestFace = 'intoxicated' | 'memory';
type Luck = 'random' | 'miss' | 'hit';
interface PreviewTable { channelId: string; round: JunoRound | null; botTurn?: { userId: string; drawnCardId: string | null; due: number } }
interface PreviewRooms { tables: Map<string, PreviewTable>; changed(channelId: string, roomId: string, table: PreviewTable, listChanged: boolean): void }

const LABEL: Record<TestFace, string> = { intoxicated: 'Entorpecido', memory: 'Alzheimer' };
const COLORS = ['coral', 'amber', 'mint', 'sky'] as const;
const offline: P2PNetworkAdapter = {
  openHost: () => Promise.resolve({ close: () => undefined }),
  connectToHost: () => Promise.reject(new Error('Preview has no network')),
};
const special = (face: TestFace): JunoCard => ({ id: crypto.randomUUID(), color: null, face });
const plain = (index: number): JunoCard => ({ id: crypto.randomUUID(), color: COLORS[index % 4]!, face: String((index * 3 + 1) % 10) as JunoFace });

class PreviewTransport extends StandaloneHostTransport {
  luck: Luck = 'random';
  botsWait = false;
  canPlayBlind = true;
  private keeper = window.setInterval(() => this.arrange(), 250);

  private access() {
    const rooms = (this as unknown as { rooms: PreviewRooms }).rooms;
    const [roomId, table] = [...rooms.tables.entries()][0]!;
    return { rooms, roomId, table };
  }
  get selfId() { return this.getContext()!.userId; }

  /** The engine flips its 50% coin with crypto; the toolbar can hold that coin. */
  override async sendCommand(body: JunoCommand): Promise<JunoSnapshot> {
    if (this.luck === 'random' || body.type !== 'play' || this.access().table.round?.intoxication?.targetUserId !== this.selfId) return super.sendCommand(body);
    const original = crypto.getRandomValues, value = this.luck === 'miss' ? 0 : 1;
    crypto.getRandomValues = (<T extends ArrayBufferView | null>(array: T): T => {
      if (array instanceof Uint32Array && array.length === 1) { array[0] = value; return array; }
      return original.call(crypto, array as never) as T;
    }) as typeof crypto.getRandomValues;
    try { return await super.sendCommand(body); } finally { crypto.getRandomValues = original; }
  }

  async deal(bots: number) {
    const { command } = useJunoStore.getState();
    for (let i = 0; i < bots; i++) await command({ type: 'addBot' });
    await command({ type: 'start' });
    const { round } = this.access().table;
    if (!round) return;
    const ordinary = (card: JunoCard) => !(JUNO_SPECIAL_FACES as readonly string[]).includes(card.face);
    round.drawPile = round.drawPile.filter(ordinary);
    for (const player of round.players) player.hand = player.hand.filter(ordinary);
    this.arrange();
  }

  /** Keeps the match going: both cards always at hand, nobody runs out, no turn clock. */
  private arrange() {
    const { rooms, roomId, table } = this.access(), { round } = table;
    if (!round || round.result) return;
    round.deadline = Date.now() + 60 * 60_000;
    if (table.botTurn && this.botsWait && !this.isHeld(table)) table.botTurn.due = Date.now() + 7_000;
    let dirty = false;
    round.players.forEach((player, seat) => {
      for (let i = 0; player.hand.length < 4; i++) { player.hand.push(plain(seat + i + player.hand.length)); dirty = true; }
      if (player.computer && player.hand.length > 9) { player.hand.length = 7; dirty = true; }
    });
    const self = round.players.find(player => player.userId === this.selfId);
    if (self && round.players[round.turn] === self && round.memoryCurse?.targetUserId !== self.userId && !round.intoxication && !round.drawnCardId) {
      if (self.hand.length > 10) { self.hand.length = 7; dirty = true; }
      for (const face of ['memory', 'intoxicated'] as const) {
        if (!self.hand.some(card => card.face === face)) { self.hand.unshift(special(face)); dirty = true; }
      }
    }
    if (dirty) rooms.changed(table.channelId, roomId, table, false);
  }
  private held: PreviewTable['botTurn'];
  private isHeld(table: PreviewTable) {
    const same = this.held === table.botTurn;
    this.held = table.botTurn;
    return same;
  }

  private reset(round: JunoRound, turn: number) {
    round.memoryCurse = undefined;
    round.intoxication = undefined;
    round.drawnCardId = null;
    round.turn = turn;
    this.access().table.botTurn = undefined;
  }

  playOnBot(face: TestFace) {
    const { round } = this.access().table;
    if (!round || round.result) return;
    this.reset(round, round.players.findIndex(player => player.userId === this.selfId));
    this.arrange();
    const card = round.players[round.turn]!.hand.find(item => item.face === face)!;
    const { rooms, roomId, table } = this.access();
    rooms.changed(table.channelId, roomId, table, false);
    void useJunoStore.getState().command({ type: 'play', cardId: card.id });
  }

  playOnMe(face: TestFace) {
    const { rooms, roomId, table } = this.access(), { round } = table;
    if (!round || round.result) return;
    const count = round.players.length, me = round.players.findIndex(player => player.userId === this.selfId);
    this.reset(round, (me - round.direction + count) % count);
    const bot = round.players[round.turn]!, card = special(face);
    // Show a readable hand first, so there is something to forget.
    round.players[me]!.hand = round.players[me]!.hand.filter(item => item.face !== 'memory' && item.face !== 'intoxicated');
    const hand = round.players[me]!.hand;
    hand.length = Math.min(hand.length, 7);
    // Something to play afterwards: one card of the active color and one wild.
    if (face === 'memory' && !this.canPlayBlind) {
      const others = COLORS.filter(color => color !== round.color);
      hand.splice(0, hand.length, ...Array.from({ length: 7 }, (_, i) => ({ ...plain(i), color: others[i % others.length]! })));
    } else if (!hand.some(item => item.color === round.color)) hand.splice(2, 1, { ...plain(0), color: round.color });
    if ((face !== 'memory' || this.canPlayBlind) && !hand.some(item => item.face === 'wild')) hand.splice(5, 1, { ...plain(0), color: null, face: 'wild' });
    for (let i = 0; hand.length < 7; i++) hand.push(plain(i + hand.length));
    rooms.changed(table.channelId, roomId, table, false);
    window.setTimeout(() => {
      // A second click may already have moved the game on.
      if (round.players[round.turn] !== bot || round.result) return;
      bot.hand.push(card);
      actInRound(round, bot.userId, { type: 'play', cardId: card.id }, Date.now());
      rooms.changed(table.channelId, roomId, table, false);
    }, 450);
  }

  override dispose() { window.clearInterval(this.keeper); super.dispose(); }
}

function Preview() {
  const [bots, setBots] = useState(1);
  const [luck, setLuck] = useState<Luck>('random');
  const [botsWait, setBotsWait] = useState(false);
  const [canPlayBlind, setCanPlayBlind] = useState(true);
  const [transport, setTransport] = useState<PreviewTransport | null>(null);

  useEffect(() => {
    const next = new PreviewTransport({ playerName: 'Você', locale: 'pt', adapter: offline });
    let live = true;
    void (async () => {
      await i18n.changeLanguage('pt');
      await useJunoPreferences.getState().bindStorage(next.storage);
      await useJunoStore.getState().initTransport(next);
      if (!live) return;
      await next.deal(bots);
      if (live) setTransport(next);
    })().catch(() => { /* Replaced by a newer table. */ });
    return () => { live = false; setTransport(null); next.dispose(); useJunoStore.getState().reset(); };
  }, [bots]);
  useEffect(() => { if (transport) { transport.luck = luck; transport.botsWait = botsWait; transport.canPlayBlind = canPlayBlind; } }, [transport, luck, botsWait, canPlayBlind]);

  const faces = ['intoxicated', 'memory'] as const;
  return <I18nextProvider i18n={i18n}>
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="bar">
        <span>Jogam em mim:
          {faces.map(face => <button key={face} type="button" disabled={!transport} className={face === 'intoxicated' ? 'numb' : undefined} onClick={() => transport?.playOnMe(face)}>{LABEL[face]}</button>)}</span>
        <span>Eu jogo no bot:
          {faces.map(face => <button key={face} type="button" disabled={!transport} className={face === 'intoxicated' ? 'numb' : undefined} onClick={() => transport?.playOnBot(face)}>{LABEL[face]}</button>)}</span>
        <label>Entorpecido, minha jogada:
          <select value={luck} onChange={event => setLuck(event.target.value as Luck)}>
            <option value="random">50% (normal)</option><option value="miss">sempre erra</option><option value="hit">sempre acerta</option>
          </select></label>
        <label>Alzheimer em mim, minha mão:
          <select value={canPlayBlind ? 'yes' : 'no'} onChange={event => setCanPlayBlind(event.target.value === 'yes')}>
            <option value="yes">tem carta pra jogar</option><option value="no">não tem carta</option>
          </select></label>
        <label><input type="checkbox" checked={botsWait} onChange={event => setBotsWait(event.target.checked)} />Bot demora a jogar</label>
        <label>Bots:
          <select value={bots} onChange={event => setBots(Number(event.target.value))}>
            {[1, 2, 3, 5].map(count => <option key={count} value={count}>{count}</option>)}
          </select></label>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>{transport && <><JunoSounds /><JunoTable /></>}</div>
    </div>
  </I18nextProvider>;
}

createRoot(document.getElementById('root')!).render(<Preview />);
