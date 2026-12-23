import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
  JUNO_TIGRINHO_DEAL_MS, JUNO_TIGRINHO_SNAP_MS, type JunoCard as Card, type JunoMove, type JunoPerson, type JunoView,
} from '@juno/engine';
import { JunoCard } from './JunoCard';
import { JUNO_ASSETS, junoCardSrcSet, junoCardUrl, JUNO_CARD_SIZES } from './junoAssets';
import { junoSeats } from './junoSeats';
import {
  TIGRINHO_DEAL_SHEET, TIGRINHO_FLIGHT_MS, TIGRINHO_FRAME_MS, TIGRINHO_SNAP_AT_MS, TIGRINHO_SNAP_SHEET, tigrinhoDepartures,
} from './junoTigrinhoTimeline';
import { layoutPixels } from '../../platform/interfaceScale';
import { useFormatters } from '../../i18n/formatters';

interface Props {
  move: JunoMove | null;
  players: JunoView['players'];
  viewerId?: string;
  resolution: JunoView['tigrinhoResolution'];
  active: boolean;
  playerName: (person: JunoPerson | undefined) => string;
  faceLabel: (card: Card) => string;
}

type Cue = { id: string; userId: string; elapsed: number; card: Card; amount: number; turned: Card | null };

/** Where the throwing hand sits inside the deal scene, and the scene inside the table. */
const HAND = { x: .42, y: .47 };
const SCENE = { x: .5, y: .42 };

function sheetFrames({ columns, rows, frames }: { columns: number; rows: number; frames: number }): Keyframe[] {
  const position = (frame: number) =>
    `${(frame % columns) / (columns - 1) * 100}% ${Math.floor(frame / columns) / (rows - 1) * 100}%`;
  return [
    ...Array.from({ length: frames }, (_, i) => ({ backgroundPosition: position(i), offset: i / frames, easing: 'step-end' })),
    // Both sheets open on the idle pose, without any card still in the air.
    { backgroundPosition: position(0), offset: 1 },
  ];
}

/** Tigrinho in the middle of the table: throwing ten cards at the author, or snapping the card into another special. */
export function JunoTigrinhoEffects(props: Props) {
  const { move, resolution, active, playerName, faceLabel, players } = props;
  const { t } = useTranslation('voice');
  const { formatNumber } = useFormatters();
  const layer = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const sprite = useRef<HTMLElement>(null);
  const flights = useRef<HTMLDivElement>(null);
  const seen = useRef(move?.id);
  const latest = useRef(props);
  const [cue, setCue] = useState<Cue | null>(null);
  const id = move?.id, resolutionId = resolution?.id;

  useEffect(() => { latest.current = props; }, [props]);
  // Keep both sheets warm: the scene starts the instant the play is confirmed.
  useEffect(() => { for (const src of [JUNO_ASSETS.tigrinhoDeal, JUNO_ASSETS.tigrinhoSnap]) new Image().src = src; }, []);
  // The drawn power, or a player leaving, ends the scene.
  useEffect(() => { if (!active || resolutionId !== id) setCue(null); }, [active, resolutionId, id]);

  useEffect(() => {
    if (!id || id === seen.current) return;
    seen.current = id;
    const current = latest.current, result = current.move?.tigrinho;
    if (!current.active || !current.move?.card || !result || current.resolution?.id !== id) return;
    const elapsed = Math.max(0, (result.outcome === 'deal' ? JUNO_TIGRINHO_DEAL_MS : JUNO_TIGRINHO_SNAP_MS) - current.resolution.remainingMs);
    if (elapsed > 1_500) return;
    setCue({
      id, elapsed, userId: current.move.userId, card: current.move.card, amount: current.move.amount ?? 0,
      turned: result.outcome === 'transform' ? { id: `${id}:turned`, color: null, face: result.face } : null,
    });
  }, [id]);

  useLayoutEffect(() => {
    if (!cue) return;
    const total = cue.turned ? JUNO_TIGRINHO_SNAP_MS : JUNO_TIGRINHO_DEAL_MS;
    const timer = window.setTimeout(() => setCue(previous => (previous === cue ? null : previous)), total - cue.elapsed);
    const animations: Animation[] = [];
    const target = flights.current;
    const cleanup = () => {
      window.clearTimeout(timer);
      for (const animation of animations) animation.cancel();
      target?.replaceChildren();
    };
    if (typeof Element.prototype.animate !== 'function'
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return cleanup;
    try {
      const sheet = cue.turned ? TIGRINHO_SNAP_SHEET : TIGRINHO_DEAL_SHEET;
      if (sprite.current) {
        animations.push(sprite.current.animate(sheetFrames(sheet), {
          duration: sheet.frames * TIGRINHO_FRAME_MS, delay: sheet.startMs - cue.elapsed, fill: 'both',
        }));
      }
      const root = layer.current, match = root?.closest('.juno-match');
      if (cue.turned || !root || !match || !target || !scene.current) return cleanup;
      const box = root.getBoundingClientRect();
      const { players: seated, viewerId } = latest.current;
      const position = Object.entries(junoSeats(seated, viewerId)).find(([, person]) => person?.userId === cue.userId)?.[0];
      const seat = match.querySelector(`[data-seat="${position}"]`);
      const cards = cue.userId === viewerId
        ? match.querySelector('.juno-hand') : seat?.querySelector('.juno-opponent-cards, .juno-partner-hand');
      let rect = cards?.getBoundingClientRect();
      if (!rect?.width || !rect.height) rect = seat?.getBoundingClientRect();
      if (!box.width || !rect?.width) return cleanup;
      const to = { x: layoutPixels(rect.x + rect.width / 2 - box.x), y: layoutPixels(rect.y + rect.height / 2 - box.y) };
      const from = {
        x: layoutPixels(box.width) * SCENE.x + scene.current.offsetWidth * (HAND.x - .5),
        y: layoutPixels(box.height) * SCENE.y + scene.current.offsetHeight * (HAND.y - .5),
      };
      const width = Math.max(34, scene.current.offsetWidth * .12), height = width * 1056 / 720;
      const back = junoCardUrl(undefined, true);
      tigrinhoDepartures(cue.amount).forEach((departure, i) => {
        const node = document.createElement('img');
        node.className = 'juno-tigrinho-flight';
        node.alt = '';
        node.draggable = false;
        node.sizes = JUNO_CARD_SIZES;
        node.srcset = junoCardSrcSet(back) ?? '';
        node.src = back;
        node.style.width = `${width}px`;
        node.style.height = `${height}px`;
        node.style.left = `${-width / 2}px`;
        node.style.top = `${-height / 2}px`;
        target.append(node);
        const spread = (i % 3 - 1) * width * .8, turn = (i % 2 ? 1 : -1) * (300 + i * 24);
        const middle = { x: (from.x + to.x) / 2 - width * 1.2 + spread, y: (from.y + to.y) / 2 - height * .5 };
        const at = (x: number, y: number, rotate: number, scale: number) => `translate3d(${x}px, ${y}px, 0) rotate(${rotate}deg) scale(${scale})`;
        animations.push(node.animate([
          { transform: at(from.x, from.y, 0, .5), opacity: 0 },
          { transform: at(from.x - width * .3, from.y - height * .1, turn * .15, .8), opacity: 1, offset: .12 },
          { transform: at(middle.x, middle.y, turn * .6, 1.15), opacity: 1, offset: .55 },
          { transform: at(to.x + spread * .5, to.y, turn, .95), opacity: 1, offset: .92 },
          { transform: at(to.x + spread * .5, to.y, turn, .8), opacity: 0 },
        ], { duration: TIGRINHO_FLIGHT_MS, delay: departure - cue.elapsed, easing: 'ease-in-out', fill: 'both' }));
      });
    } catch {
      // Decorative animation failure must never interrupt gameplay.
    }
    return cleanup;
  }, [cue]);

  const total = cue?.turned ? JUNO_TIGRINHO_SNAP_MS : JUNO_TIGRINHO_DEAL_MS;
  const revealAt = cue?.turned ? TIGRINHO_SNAP_AT_MS : tigrinhoDepartures(1)[0]!;
  return (
    <div ref={layer} className="juno-effects juno-tigrinho-effects">
      {cue && (
        <div
          key={cue.id}
          ref={scene}
          className={`juno-tigrinho-scene ${cue.turned ? 'juno-tigrinho-snap' : 'juno-tigrinho-deal'}`}
          style={{
            '--tigrinho-from': `${-cue.elapsed}ms`,
            '--tigrinho-snap': `${revealAt - cue.elapsed}ms`,
            '--tigrinho-out': `${total - 300 - cue.elapsed}ms`,
          } as CSSProperties}
        >
          <span className="juno-tigrinho-glow" aria-hidden="true" />
          <i ref={sprite} className="juno-tigrinho-sprite" aria-hidden="true"
            style={{ backgroundImage: `url("${cue.turned ? JUNO_ASSETS.tigrinhoSnap : JUNO_ASSETS.tigrinhoDeal}")` }} />
          {cue.turned && <>
            <span className="juno-tigrinho-flash" aria-hidden="true" />
            <div className="juno-tigrinho-card" aria-hidden="true">
              <div className="juno-tigrinho-card-inner">
                <div className="juno-tigrinho-card-face"><JunoCard card={cue.card} /></div>
                <div className="juno-tigrinho-card-face juno-tigrinho-card-new"><JunoCard card={cue.turned} /></div>
              </div>
            </div>
          </>}
          <div className="juno-tigrinho-banner glass" role="status" aria-live="polite">
            <div className="juno-tigrinho-banner-head">
              <img className="juno-tigrinho-banner-icon" src={JUNO_ASSETS.tigrinho} alt="" aria-hidden="true" draggable={false} />
              <strong>{t('juno.tigrinho.banner')}</strong>
            </div>
            <span className="juno-tigrinho-banner-copy">{cue.turned
              ? t('juno.tigrinho.transformed', { card: faceLabel(cue.turned) })
              : t('juno.tigrinho.dealt', { name: playerName(players.find(p => p.userId === cue.userId)), amount: formatNumber(cue.amount) })}</span>
          </div>
        </div>
      )}
      <div ref={flights} aria-hidden="true" />
    </div>
  );
}
