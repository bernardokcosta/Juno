import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { JUNO_COLORS, canPlayJuno, type JunoCard as Card, type JunoColor, type JunoPerson, type JunoReportOpportunity, type JunoView } from '@juno/engine';
import { useJunoStore } from '../../stores/junoStore';
import { keepUnchanged } from '../../stores/keepUnchanged';
import { useSpaceStore } from '../../stores/spaceStore';
import { useSharedSecondBeat } from '../../hooks/useSharedSecondBeat';
import { useFormatters } from '../../i18n/formatters';
import { JunoCard, JUNO_PALETTE } from './JunoCard';
import { JunoPlayerBadge } from './JunoPlayerBadge';
import { JUNO_ASSETS } from './junoAssets';
import { junoPartnerId, junoSeats, type JunoSeatPosition } from './junoSeats';
import { JunoEffects } from './JunoEffects';
import { JunoMemoryEffects } from './JunoMemoryEffects';
import { JunoIntoxicatedEffects } from './JunoIntoxicatedEffects';
import { useJunoForgottenHand } from './useJunoForgottenHand';
import { JunoPizzaEffects } from './JunoPizzaEffects';
import { JunoMonarchEffects } from './JunoMonarchEffects';
import { JunoMonarchPicker } from './JunoMonarchPicker';
import { JunoZikaEffects } from './JunoZikaEffects';
import { JunoGalinhauvesEffects } from './JunoGalinhauvesEffects';
import { JunoDoidocaoEffects } from './JunoDoidocaoEffects';
import { useJunoPizzaPresentation } from './useJunoPizzaPresentation';
import { useJunoDoidocaoPresentation } from './useJunoDoidocaoPresentation';
import { JunoTigrinhoEffects } from './JunoTigrinhoEffects';
import { useJunoTigrinhoPresentation } from './useJunoTigrinhoPresentation';
import { revealJunoCard } from './junoHandScroll';

const COLOR_KEYS = { coral: 'juno.colors.coral', amber: 'juno.colors.amber', mint: 'juno.colors.mint', sky: 'juno.colors.sky' } as const;
const FACE_KEYS = { skip: 'juno.faces.skip', reverse: 'juno.faces.reverse', draw2: 'juno.faces.draw2', wild: 'juno.faces.wild', draw4: 'juno.faces.draw4', memory: 'juno.faces.memory', intoxicated: 'juno.intoxicated.title', pizza: 'juno.pizza.title', monarch: 'juno.monarch.title', zika: 'juno.zika.title', galinhauves: 'juno.galinhauves.title', doidocao: 'juno.doidocao.title', tigrinho: 'juno.tigrinho.title' } as const;

const NO_CARDS: readonly Card[] = [];
/** juno.css overlaps the cards just enough for this many to fit the tray. */
const fanStyle = (cards: number) => ({ '--juno-gaps': Math.max(1, cards - 1) }) as CSSProperties;

/** Whole seconds left once the running effect is over. The countdowns rest while Veyvox has the table off screen. */
function useSecondsLeft(remainingMs: number, observedAt: number, resolutionMs: number): number {
  const onScreen = useJunoStore(s => s.context?.visible !== false);
  return useSharedSecondBeat(now => {
    const turnElapsed = Math.max(0, Math.max(0, now - observedAt) - resolutionMs);
    return Math.ceil(Math.max(0, remainingMs - turnElapsed) / 1000);
  }, onScreen);
}

/* A move stays the same object until the next one, so the effects sit out every other change of the table. */
const Effects = memo(JunoEffects);
const MemoryEffects = memo(JunoMemoryEffects);
const IntoxicatedEffects = memo(JunoIntoxicatedEffects);
const PizzaEffects = memo(JunoPizzaEffects);
const MonarchEffects = memo(JunoMonarchEffects);
const ZikaEffects = memo(JunoZikaEffects);
const GalinhauvesEffects = memo(JunoGalinhauvesEffects);
const DoidocaoEffects = memo(JunoDoidocaoEffects);
const TigrinhoEffects = memo(JunoTigrinhoEffects);

function JunoTurnTimer({ remainingMs, observedAt, resolutionMs }: { remainingMs: number; observedAt: number; resolutionMs: number }) {
  const { t } = useTranslation('voice');
  const { formatDuration } = useFormatters();
  const seconds = useSecondsLeft(remainingMs, observedAt, resolutionMs);
  return <span className="juno-timer" aria-label={t('juno.turnTime')}>{formatDuration(seconds)}</span>;
}

function JunoReportButton({
  opportunity,
  observedAt,
  resolutionMs,
  disabled,
  label,
  descriptionId,
  onReport,
}: {
  opportunity: JunoReportOpportunity;
  observedAt: number;
  resolutionMs: number;
  disabled: boolean;
  label: string;
  descriptionId: string;
  onReport: () => void;
}) {
  const { t } = useTranslation('voice');
  const { formatNumber } = useFormatters();
  const reportSeconds = useSecondsLeft(opportunity.remainingMs, observedAt, resolutionMs);
  return <>
    <button
      type="button"
      className="juno-report"
      aria-label={label}
      aria-describedby={descriptionId}
      title={label}
      disabled={disabled || reportSeconds <= 0}
      onClick={() => {
        if (!disabled && opportunity.remainingMs > Math.max(0, Date.now() - observedAt - resolutionMs)) {
          onReport();
        }
      }}
    >
      <img src={JUNO_ASSETS.hammerStill} alt="" aria-hidden="true" draggable={false} />
    </button>
    <span id={descriptionId} className="sr-only">{t('juno.reportTime', { seconds: formatNumber(reportSeconds) })}</span>
  </>;
}

type ChooseCard = (card: Card, button: HTMLButtonElement) => void;

/** One card of the open hand. A long hand is the heaviest thing on the table, so a card renders only for its own changes. */
const HandCard = memo(function HandCard({ card, label, legal, disabled, doubled, zikaNew, eggNew, onChoose }: {
  card: Card; label: string; legal: boolean; disabled: boolean; doubled: boolean; zikaNew: boolean; eggNew: boolean; onChoose: ChooseCard;
}) {
  const { t } = useTranslation('voice');
  return <button data-card-id={card.id} type="button" className={`juno-hand-card${legal ? ' juno-card-legal' : ''}${zikaNew ? ' juno-hand-card-zika-new' : ''}${card.egg === 'heavy' ? ' juno-hand-card-egg-heavy' : ''}${eggNew ? ' juno-hand-card-egg-new' : ''}`}
    disabled={disabled} aria-label={t('juno.playCard', { card: label })} title={label}
    onClick={event => onChoose(card, event.currentTarget)}><JunoCard card={card} />{doubled && <span className="juno-double-vision" aria-hidden="true"><JunoCard card={card} /></span>}</button>;
});

/** One place at the table. Only an open report needs the clock and `disabled`; the others get constants and stay put. */
const Seat = memo(function Seat({ position, person, spaceId, self, active, next, team, partnerHand, cursed, intoxicated, monarchTarget, auras,
  supportsReports, opportunity, descriptionId, observedAt, resolutionMs, disabled, cardLabel, playerName }: {
  position: JunoSeatPosition; person: JunoView['players'][number] | null; spaceId: string; self: boolean; active: boolean; next: boolean; team: 1 | 2 | undefined;
  partnerHand: Card[] | null; cursed: boolean; intoxicated: boolean; monarchTarget: boolean; auras: boolean;
  supportsReports: boolean; opportunity: JunoReportOpportunity | undefined; descriptionId: string; observedAt: number; resolutionMs: number; disabled: boolean;
  cardLabel: (card: Card) => string; playerName: (person: JunoPerson | undefined) => string;
}) {
  const { t } = useTranslation('voice');
  const command = useJunoStore(s => s.command);
  const side = position === 'left' || position === 'right';
  const visibleCards = Math.min(10, person?.cardCount ?? 0);
  const reportControl = supportsReports && person && <div className="juno-report-anchor">{opportunity && <JunoReportButton
    opportunity={opportunity}
    observedAt={observedAt}
    resolutionMs={resolutionMs}
    disabled={disabled}
    label={t('juno.reportPlayer', { name: playerName(person) })}
    descriptionId={descriptionId}
    onReport={() => void command({ type: 'report', targetUserId: opportunity.targetUserId, opportunityId: opportunity.id })}
  />}</div>;
  return <div data-seat={position} className={`juno-seat juno-seat-${position}${partnerHand ? ' juno-seat-partner' : ''}${cursed ? ' juno-seat-memory' : ''}${intoxicated ? ' juno-seat-intoxicated' : ''}${monarchTarget ? ' juno-seat-monarch-target' : ''}`}>
    {person ? <>
      {cursed && <span className="sr-only">{t('juno.memory.affected', { name: playerName(person) })}</span>}
      {intoxicated && <span className="sr-only">{t('juno.intoxicated.affected', { name: playerName(person) })}</span>}
      <div className="juno-player-controls"><JunoPlayerBadge person={person} spaceId={spaceId} self={self}
        active={active} next={next} detail={t('juno.cardCount', { count: person.cardCount })} reportControl={reportControl} auras={auras} team={team} />
        {person.announced && <span className="juno-called">{t('juno.name')}</span>}
      </div>
      {partnerHand ? <div className="juno-partner-hand" role="group" aria-label={t('juno.partnerHand')} tabIndex={0} style={fanStyle(partnerHand.length)}>
        {partnerHand.map(card => {
          const label = cardLabel(card);
          return <span key={card.id} className="juno-partner-card" role="img" aria-label={label} title={label}><JunoCard card={card} /></span>;
        })}
      </div> : !self && <div className={`juno-opponent-cards${side ? ' juno-side-hand' : ''}`} aria-hidden="true">
        {Array.from({ length: visibleCards }, (_, i) => side
          ? <span key={i} className="juno-side-card" style={{ '--juno-card-tilt': `${(i - 3) * 3}deg` } as CSSProperties}><JunoCard back floured={i < (person.flouredCardCount ?? 0)} /></span>
          : <JunoCard back key={i} floured={i < (person.flouredCardCount ?? 0)} />)}
      </div>}
    </> : <span className="juno-empty-position" aria-label={t('juno.emptySeat')} />}
  </div>;
});

export const JunoMatch = memo(function JunoMatch() {
  const { t } = useTranslation(['voice', 'common']); const { formatNumber } = useFormatters();
  const { snapshot, target, connected, pending, stale, command, load, observedAt } = useJunoStore(
    useShallow(s => ({
      snapshot: s.snapshot,
      target: s.target,
      connected: s.connected,
      pending: s.pending,
      stale: s.stale,
      command: s.command,
      load: s.load,
      observedAt: s.observedAt,
    })),
  );
  const spaceId = useSpaceStore(s => target ? s.spaceChannelIndex.get(target.channelId)?.spaceId ?? '' : '');
  const [colorChoice, setColorChoice] = useState<{ card: Card; revision: number; gameId: string } | null>(null);
  const [monarchChoice, setMonarchChoice] = useState<{ card: Card; revision: number; gameId: string } | null>(null);
  const [monarchHoverTarget, setMonarchHoverTarget] = useState<string | null>(null);
  const [monarchPulse, setMonarchPulse] = useState(false);
  const [zikaNewIds, setZikaNewIds] = useState<string[]>([]);
  const [galinhauvesNewIds, setGalinhauvesNewIds] = useState<string[]>([]);
  const [announceRevision, setAnnounceRevision] = useState<number | null>(null);
  const [resolutionDoneAt, setResolutionDoneAt] = useState(0);
  const colorTrigger = useRef<HTMLButtonElement | null>(null);
  const monarchTrigger = useRef<HTMLButtonElement | null>(null);
  const hand = useRef<HTMLDivElement>(null);
  const reportDescriptionId = useId();
  const presentation = useJunoPizzaPresentation(snapshot?.game ?? null, target?.userId, observedAt, connected && !stale);
  const { game: carriedGame, stage: doidocaoStage } = useJunoDoidocaoPresentation(presentation.game, target?.userId, observedAt, connected && !stale);
  const stagedGame = useJunoTigrinhoPresentation(carriedGame, target?.userId, observedAt, connected && !stale);
  // While cards fly, each landing rebuilds every player and hand: only the ones it changed should render.
  const shownGame = useRef(stagedGame);
  const game = keepUnchanged(shownGame.current, stagedGame);
  useLayoutEffect(() => { shownGame.current = game; }, [game]);
  const { forgotten, recalled } = useJunoForgottenHand(game?.hand ?? NO_CARDS, game?.memoryCurse?.targetUserId === target?.userId ? game?.memoryCurse?.id : undefined);
  const resolutionMs = (game?.pizzaResolution ?? game?.doidocaoResolution ?? game?.tigrinhoResolution)?.remainingMs ?? 0;
  // The snap ends with a new move from the server: the power the Tigrinho turned into.
  const powerPending = !!game?.tigrinhoResolution && game.lastMove?.tigrinho?.outcome !== 'deal';

  useEffect(() => {
    if (resolutionMs <= 0) return;
    const wait = Math.max(0, resolutionMs - Math.max(0, Date.now() - observedAt));
    const done = () => {
      setResolutionDoneAt(Date.now());
      // Ask for the drawn power right away instead of waiting for the next server tick.
      if (powerPending) void load();
    };
    if (wait <= 0) {
      setResolutionDoneAt(Date.now());
      return;
    }
    const id = window.setTimeout(done, wait + 20);
    return () => window.clearTimeout(id);
  }, [resolutionMs, observedAt, powerPending, load]);

  // A long hand scrolls: when your turn starts, or you draw, bring a playable card into view.
  const turnKey = game?.phase === 'playing' && game.currentPlayerId === target?.userId ? `${game.id}:${game.drawnCardId ?? game.lastMove?.id ?? ''}` : null;
  useEffect(() => {
    if (turnKey && hand.current) revealJunoCard(hand.current);
  }, [turnKey]);

  const zikaNewSet = useMemo(() => new Set(zikaNewIds), [zikaNewIds]);
  const galinhauvesNewSet = useMemo(() => new Set(galinhauvesNewIds), [galinhauvesNewIds]);

  const faceLabel = useCallback((card: Card) => /^\d$/.test(card.face) ? formatNumber(Number(card.face)) : t(FACE_KEYS[card.face as keyof typeof FACE_KEYS]), [t, formatNumber]);
  const cardLabel = useCallback((card: Card) => card.egg === 'heavy'
    ? `${t('juno.galinhauves.coveredCard')}${card.floured ? `, ${t('juno.pizza.floured')}` : ''}`
    : `${t('juno.card', { color: card.color ? t(COLOR_KEYS[card.color]) : '', face: faceLabel(card) })}${card.floured ? `, ${t('juno.pizza.floured')}` : ''}${card.egg === 'light' ? `, ${t('juno.galinhauves.stainedCard')}` : ''}`, [t, faceLabel]);
  const playerName = useCallback((person: JunoPerson | undefined) => person?.computer ? t('juno.botName', { number: person.computer }) : person?.nickname ?? person?.name ?? '', [t]);
  // The cards keep one handler for good, and it always runs what the latest table decided below.
  const latestChoose = useRef<ChooseCard>(() => undefined);
  const onChoose = useCallback<ChooseCard>((card, button) => latestChoose.current(card, button), []);
  let choose: ChooseCard = () => undefined;
  useLayoutEffect(() => { latestChoose.current = choose; });

  if (!snapshot || !game || game.phase !== 'playing') return null;
  const revision = snapshot.revision; const selfId = target?.userId;
  const resolving = powerPending || resolutionMs > 0 && resolutionMs > Math.max(0, Math.max(Date.now(), resolutionDoneAt) - observedAt);
  const disabled = !connected || pending || stale || resolving; const myTurn = game.currentPlayerId === selfId;
  const isPlayer = game.players.some(p => p.userId === selfId);
  const blind = isPlayer && game.memoryCurse?.targetUserId === selfId;
  const intoxicated = isPlayer && game.intoxication?.targetUserId === selfId;
  const handCount = blind ? game.maskedHand?.length ?? 0 : game.hand.length;
  const current = game.players.find(p => p.userId === game.currentPlayerId);
  const seats = junoSeats(game.players, selfId);
  const self = game.players.find(p => p.userId === selfId);
  const sayJuno = game.supportsAnnounce ? self?.announced === true : announceRevision === revision;
  const next = game.players[(game.players.findIndex(p => p.userId === game.currentPlayerId) + game.direction + game.players.length) % game.players.length];
  const chosen = colorChoice?.revision === revision && colorChoice.gameId === game.id && myTurn && !resolving ? colorChoice.card : null;
  const chosenMonarch = monarchChoice?.revision === revision && monarchChoice.gameId === game.id && myTurn && !resolving ? monarchChoice.card : null;
  const canPlay = (card: Card) => myTurn && !powerPending && !!game.topCard && !!game.color
    && (!game.drawnCardId || game.drawnCardId === card.id)
    && ((card.egg === 'heavy' && game.stackDraw === 0) || canPlayJuno(card, game.hand, game.topCard, game.color, game.stackDraw));
  const hasPlayableCard = !blind && myTurn && game.hand.some(card => canPlay(card));
  const mustDraw = isPlayer && myTurn && !powerPending && !blind && !game.drawnCardId && !hasPlayableCard;
  const play = (card: Card, color?: JunoColor, targetUserId?: string) => {
    void command({ type: 'play', cardId: card.id, ...(color ? { color } : {}), ...(targetUserId ? { targetUserId } : {}), announce: sayJuno });
    setColorChoice(null); setMonarchChoice(null); setMonarchHoverTarget(null);
  };
  choose = (card, button) => {
    if (card.egg === 'heavy') play(card);
    else if (card.face === 'monarch') {
      if (game.hand.length <= 1) play(card);
      else { monarchTrigger.current = button; setColorChoice(null); setMonarchChoice({ card, revision, gameId: game.id }); }
    } else if (card.color || card.face === 'memory' || card.face === 'intoxicated' || card.face === 'pizza' || card.face === 'zika' || card.face === 'galinhauves' || card.face === 'doidocao' || card.face === 'tigrinho') play(card);
    else { colorTrigger.current = button; setMonarchChoice(null); setColorChoice({ card, revision, gameId: game.id }); }
  };
  const cancelColor = () => { setColorChoice(null); colorTrigger.current?.focus(); };
  const cancelMonarch = () => { setMonarchChoice(null); setMonarchHoverTarget(null); monarchTrigger.current?.focus(); };
  const teams = game.mode === 'duo' ? game.teams : null;
  const teamOf = (userId: string | undefined): 1 | 2 | undefined =>
    !userId || !teams ? undefined : teams.a.includes(userId) ? 1 : teams.b.includes(userId) ? 2 : undefined;
  const partnerId = junoPartnerId(game, selfId);
  const seat = (position: JunoSeatPosition) => {
    const person = seats[position];
    const opportunity = game.supportsReports && isPlayer && person?.userId !== selfId && person?.cardCount === 1 && !person.announced
      ? game.reportOpportunities?.find(window => window.targetUserId === person?.userId) : undefined;
    return <Seat key={position} position={position} person={person} spaceId={spaceId} self={!!person && person.userId === selfId}
      active={!!person && person.userId === game.currentPlayerId} next={!!person && person.userId === next?.userId} team={teamOf(person?.userId)}
      partnerHand={person && person.userId === partnerId && game.partnerHand.length > 0 ? game.partnerHand : null}
      cursed={!!person && game.memoryCurse?.targetUserId === person.userId} intoxicated={!!person && game.intoxication?.targetUserId === person.userId}
      monarchTarget={!!chosenMonarch && !!person && monarchHoverTarget === person.userId} auras={!!(game.memoryEnabled || game.intoxicatedEnabled)}
      supportsReports={!!game.supportsReports} opportunity={opportunity} descriptionId={`${reportDescriptionId}-${position}`}
      observedAt={opportunity ? observedAt : 0} resolutionMs={opportunity ? resolutionMs : 0} disabled={!!opportunity && disabled}
      cardLabel={cardLabel} playerName={playerName} />;
  };
  const movePlayer = game.players.find(p => p.userId === game.lastMove?.userId);
  const moveTarget = game.players.find(p => p.userId === game.lastMove?.targetUserId);
  const effectPlayer = game.lastMove?.type === 'report' ? moveTarget : movePlayer;
  const movePosition = Object.entries(seats).find(([, person]) => person?.userId === effectPlayer?.userId)?.[0] ?? 'top';
  return <div className={`juno-match${game.supportsReports ? ' juno-reports' : ''}${myTurn ? ' juno-my-turn' : ''}${blind ? ' juno-memory-active' : ''}${intoxicated ? ' juno-intoxicated-active' : ''}${game.stackDraw > 0 ? ' juno-stack-active' : ''}${doidocaoStage ? ` juno-doidocao-${doidocaoStage}` : ''}`}>
    <Effects move={game.lastMove} position={movePosition} name={playerName(effectPlayer)} viewerId={selfId} stackDraw={game.stackDraw} topCardFace={game.topCard?.face} />
    <MemoryEffects move={game.lastMove} players={game.players} viewerId={selfId} curse={game.memoryCurse} active={connected && !stale} enabled={!!game.memoryEnabled} />
    {game.intoxicatedEnabled && <IntoxicatedEffects move={game.lastMove} players={game.players} viewerId={selfId} intoxication={game.intoxication} active={connected && !stale} />}
    <PizzaEffects move={game.lastMove} players={game.players} direction={game.direction} viewerId={selfId} resolution={game.pizzaResolution} active={connected && !stale} startedAt={game.pizzaResolution ? presentation.startedAt : 0} onStop={presentation.onStop} />
    <MonarchEffects move={game.lastMove} players={game.players} viewerId={selfId} active={connected && !stale} playerName={playerName} onSwapPulse={setMonarchPulse} />
    <ZikaEffects move={game.lastMove} players={game.players} viewerId={selfId} active={connected && !stale} playerName={playerName} onZikaHighlight={setZikaNewIds} />
    <GalinhauvesEffects move={game.lastMove} players={game.players} viewerId={selfId} active={connected && !stale} playerName={playerName} onEggHighlight={setGalinhauvesNewIds} />
    {game.doidocaoEnabled && <DoidocaoEffects move={game.lastMove} players={game.players} viewerId={selfId} resolution={game.doidocaoResolution} active={connected && !stale} />}
    {game.tigrinhoEnabled && <TigrinhoEffects move={game.lastMove} players={game.players} viewerId={selfId} resolution={game.tigrinhoResolution} active={connected && !stale} playerName={playerName} faceLabel={faceLabel} />}
    <div className={`juno-arena${teams ? ' juno-arena-duo' : ''}`}>
      <img className="juno-orbit" src={JUNO_ASSETS.orbit} alt="" aria-hidden="true" />
      {seat('top')}{seats.topLeft && seat('topLeft')}{seats.topRight && seat('topRight')}{seat('left')}{seat('right')}
      <div className="juno-center"><div className="juno-piles">
        <div className="juno-pile"><div className={`juno-discard${blind ? ' juno-memory-pile' : ''}`} aria-label={blind ? t('juno.memory.hiddenPile') : game.topCard ? cardLabel(game.topCard) : undefined}>
          {blind ? <span className="juno-hidden-face" aria-hidden="true" /> : <JunoCard card={game.topCard ?? undefined} />}{intoxicated && !blind && <span className="juno-double-vision" aria-hidden="true"><JunoCard card={game.topCard ?? undefined} /></span>}
        </div><span>{t('juno.discardPile')}</span></div>
        <div className="juno-pile">{isPlayer ? <button type="button" className={`juno-draw-art${mustDraw ? ' juno-draw-suggested' : ''}`} aria-label={t('juno.drawPile')}
          disabled={disabled || !myTurn || !!game.drawnCardId} onClick={() => void command({ type: 'draw' })}><JunoCard back /></button>
          : <div className="juno-draw-art"><JunoCard back /></div>}<span>{t('juno.drawPile')}</span></div>
      </div><div className="juno-table-info">
        {blind ? <span className="juno-memory-indicator" title={t('juno.memory.title')} aria-label={t('juno.memory.title')} />
          : game.color && <span className="juno-active-color" title={t('juno.activeColor', { color: t(COLOR_KEYS[game.color]) })} aria-label={t('juno.activeColor', { color: t(COLOR_KEYS[game.color]) })}><i style={{ backgroundColor: JUNO_PALETTE[game.color] }} /></span>}
        <span className="juno-direction" title={game.direction === 1 ? t('juno.clockwise') : t('juno.counterclockwise')}><b aria-hidden="true">{game.direction === 1 ? '↻' : '↺'}</b></span>
        <JunoTurnTimer remainingMs={game.remainingMs} observedAt={observedAt} resolutionMs={resolutionMs} />
      </div>{blind && <p id={`${reportDescriptionId}-memory`} className="juno-memory-message" role="status">{t('juno.memory.instruction')}</p>}
      {intoxicated && <p id={`${reportDescriptionId}-intoxicated`} className="juno-intoxicated-message glass" role="status">{t('juno.intoxicated.instruction')}</p>}</div>
      {resolving && game.pizzaResolution && <p className="juno-pizza-status glass" role="status">{t('juno.pizza.resolving')}</p>}
    </div>
    {!resolving && <div className="sr-only" role="status" aria-live="polite">{myTurn ? t('juno.yourTurn') : t('juno.theirTurn', { name: current?.name ?? '' })}</div>}
    {isPlayer ? <>
      <div className={`juno-hand${monarchPulse ? ' juno-hand-monarch-swapped' : ''}${recalled && !blind ? ' juno-hand-recalled' : ''}`} role="group" aria-label={t('juno.yourHand')} style={fanStyle(handCount)} ref={hand} aria-describedby={blind ? `${reportDescriptionId}-memory` : intoxicated ? `${reportDescriptionId}-intoxicated` : undefined}>
        {blind ? (game.maskedHand ?? []).map((slot, index) => <button key={slot.id} type="button" className="juno-hand-card juno-hidden-card"
          disabled={disabled || !myTurn} aria-label={t('juno.memory.hiddenCard', { number: formatNumber(index + 1) })} title={t('juno.memory.hiddenCard', { number: formatNumber(index + 1) })}
          onClick={() => void command({ type: 'play', cardId: slot.id, announce: sayJuno })}><span className="juno-hidden-face" aria-hidden="true"><b>?</b></span>{forgotten?.has(slot.id) && <span className="juno-forgotten-face" style={{ '--juno-forget': index / Math.max(1, handCount - 1) } as CSSProperties} aria-hidden="true"><JunoCard card={forgotten.get(slot.id)} /></span>}</button>)
          : game.hand.map(card => { const legal = canPlay(card); return <HandCard key={card.id} card={card} label={cardLabel(card)} legal={legal} disabled={disabled || !legal} doubled={!!intoxicated}
            zikaNew={zikaNewSet.has(card.id)} eggNew={galinhauvesNewSet.has(card.id)} onChoose={onChoose} />; })}
      </div>
      {chosen && !blind && <fieldset className="juno-color-picker glass" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); cancelColor(); } }}>
        <legend>{t('juno.chooseColor')}</legend>
        {JUNO_COLORS.map((color, i) => <button key={color} type="button" autoFocus={i === 0} disabled={disabled} className="juno-color-choice"
          style={{ backgroundColor: JUNO_PALETTE[color] }} onClick={() => play(chosen, color)}>{t(COLOR_KEYS[color])}</button>)}
        <button type="button" className="juno-text-button" onClick={cancelColor}>{t('common:actions.cancel')}</button>
      </fieldset>}
      {chosenMonarch && !blind && <JunoMonarchPicker
        card={chosenMonarch}
        targets={game.players.filter(p => p.userId !== selfId)}
        myNextCount={Math.max(0, game.hand.length - 1)}
        disabled={disabled}
        playerName={playerName}
        teamOf={teamOf}
        onSelect={targetUserId => play(chosenMonarch, undefined, targetUserId)}
        onCancel={cancelMonarch}
        onHoverTarget={setMonarchHoverTarget}
      />}
    </> : <p className="juno-spectator">{t('juno.spectating')}</p>}
    <div className="juno-hand-actions"><div className="juno-local-player">{seat('bottom')}</div>
      {isPlayer && <>
        {game.drawnCardId && !blind && <button type="button" className="juno-text-button juno-pass" aria-label={t('juno.pass')} title={t('juno.pass')} disabled={disabled || !myTurn} onClick={() => void command({ type: 'pass' })}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="m5 5 7 7-7 7m7-14 7 7-7 7" /></svg>
          <span className="juno-pass-label">{t('juno.pass')}</span></button>}
        <button type="button" className={`juno-announce${sayJuno ? ' juno-announce-ready' : ''}`} aria-label={t('juno.sayJuno')} title={t('juno.sayJuno')}
          aria-pressed={sayJuno} disabled={disabled || !myTurn || handCount !== 2 || game.supportsAnnounce && sayJuno}
          onClick={() => { if (game.supportsAnnounce) void command({ type: 'announce' }); else setAnnounceRevision(sayJuno ? null : revision); }}><img src={JUNO_ASSETS.logo} alt="" aria-hidden="true" /></button>
      </>}
    </div>
    {game.lastMove?.type === 'play' && <p className="sr-only" role="status">{t('juno.lastPlay', { name: movePlayer?.name ?? '', card: game.lastMove.card ? cardLabel(game.lastMove.card) : '' })}
      {!!game.lastMove.amount && game.lastMove.card?.face !== 'zika' && game.lastMove.card?.face !== 'galinhauves' && game.lastMove.card?.face !== 'tigrinho' && <span> {t('juno.missedJuno')}</span>}</p>}
    {game.lastMove?.type === 'play' && game.lastMove.card?.face === 'monarch' && game.lastMove.targetUserId && <p className="sr-only" role="status">{t('juno.monarch.swapped', { actor: playerName(movePlayer), target: playerName(moveTarget) })}</p>}
    {game.lastMove?.type === 'play' && game.lastMove.card?.face === 'zika' && game.lastMove.targetUserId && <p className="sr-only" role="status">
      {(game.lastMove.amount ?? 0) === 0
        ? t('juno.zika.escaped', { target: playerName(moveTarget) })
        : game.lastMove.amount === 1
          ? t('juno.zika.swappedOne', { target: playerName(moveTarget) })
          : t('juno.zika.swapped', { target: playerName(moveTarget), amount: formatNumber(game.lastMove.amount ?? 0) })}
    </p>}
    {game.lastMove?.type === 'play' && game.lastMove.card?.face === 'galinhauves' && game.lastMove.targetUserId && <p className="sr-only" role="status">
      {(game.lastMove.amount ?? 0) === 0
        ? t('juno.galinhauves.escaped', { target: playerName(moveTarget) })
        : game.lastMove.amount === 1
          ? t('juno.galinhauves.eggedOne', { target: playerName(moveTarget) })
          : t('juno.galinhauves.egged', { target: playerName(moveTarget), amount: formatNumber(game.lastMove.amount ?? 0) })}
    </p>}
    {game.lastMove?.type === 'announce' && <p className="sr-only" role="status">{t('juno.announcedBy', { name: movePlayer?.name ?? '' })}</p>}
    {game.lastMove?.type === 'report' && <p className="sr-only" role="status" aria-label={t('juno.report')}>
      {t('juno.reportConfirmed', { reporter: playerName(movePlayer), target: playerName(moveTarget), amount: formatNumber(game.lastMove.amount ?? 0) })}</p>}
    {game.lastMove?.type === 'memory_miss' && <p className="sr-only" role="status">{t(game.lastMove.drewBlind ? 'juno.memory.drawMiss' : 'juno.memory.miss', { name: playerName(movePlayer), amount: formatNumber(game.lastMove.amount ?? 0) })}</p>}
    {game.lastMove?.type === 'intoxicated_miss' && <p className="sr-only" role="status">{t('juno.intoxicated.miss', { name: playerName(movePlayer), amount: formatNumber(game.lastMove.amount ?? 0) })}</p>}
    {game.lastMove?.type === 'egg_miss' && <p className="sr-only" role="status">{t('juno.galinhauves.miss', { name: playerName(movePlayer), amount: formatNumber(game.lastMove.amount ?? 0) })}</p>}
    {game.lastMove?.intoxicatedColor && <p className="sr-only" role="status">{t('juno.intoxicated.colorChanged', { name: playerName(movePlayer) })}</p>}
  </div>;
});
