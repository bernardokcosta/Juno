import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { JUNO_COLORS, canPlayJuno, type JunoCard as Card, type JunoColor, type JunoPerson, type JunoReportOpportunity } from '@juno/engine';
import { useJunoStore } from '../../stores/junoStore';
import { useSpaceStore } from '../../stores/spaceStore';
import { useSharedSecondBeat } from '../../hooks/useSharedSecondBeat';
import { useFormatters } from '../../i18n/formatters';
import { JunoCard, JUNO_PALETTE } from './JunoCard';
import { JunoPlayerBadge } from './JunoPlayerBadge';
import { JUNO_ASSETS } from './junoAssets';
import { junoPartnerId, junoSeats } from './junoSeats';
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

/** The countdowns rest while Veyvox has the table off screen. */
const useOnScreen = () => useJunoStore(s => s.context?.visible !== false);

function JunoTurnTimer({ remainingMs, observedAt, resolutionMs }: { remainingMs: number; observedAt: number; resolutionMs: number }) {
  const { t } = useTranslation('voice');
  const { formatDuration } = useFormatters();
  const now = useSharedSecondBeat(useOnScreen());
  const elapsed = Math.max(0, now - observedAt);
  const turnElapsed = Math.max(0, elapsed - resolutionMs);
  const seconds = Math.ceil(Math.max(0, remainingMs - turnElapsed) / 1000);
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
  const now = useSharedSecondBeat(useOnScreen());
  const elapsed = Math.max(0, now - observedAt);
  const turnElapsed = Math.max(0, elapsed - resolutionMs);
  const reportSeconds = Math.ceil(Math.max(0, opportunity.remainingMs - turnElapsed) / 1000);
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

export function JunoMatch() {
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
  const game = useJunoTigrinhoPresentation(carriedGame, target?.userId, observedAt, connected && !stale);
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
  const faceLabel = (card: Card) => /^\d$/.test(card.face) ? formatNumber(Number(card.face)) : t(FACE_KEYS[card.face as keyof typeof FACE_KEYS]);
  const cardLabel = (card: Card) => card.egg === 'heavy'
    ? `${t('juno.galinhauves.coveredCard')}${card.floured ? `, ${t('juno.pizza.floured')}` : ''}`
    : `${t('juno.card', { color: card.color ? t(COLOR_KEYS[card.color]) : '', face: faceLabel(card) })}${card.floured ? `, ${t('juno.pizza.floured')}` : ''}${card.egg === 'light' ? `, ${t('juno.galinhauves.stainedCard')}` : ''}`;
  const canPlay = (card: Card) => myTurn && !powerPending && !!game.topCard && !!game.color
    && (!game.drawnCardId || game.drawnCardId === card.id)
    && ((card.egg === 'heavy' && game.stackDraw === 0) || canPlayJuno(card, game.hand, game.topCard, game.color, game.stackDraw));
  const hasPlayableCard = !blind && myTurn && game.hand.some(card => canPlay(card));
  const mustDraw = isPlayer && myTurn && !powerPending && !blind && !game.drawnCardId && !hasPlayableCard;
  const play = (card: Card, color?: JunoColor, targetUserId?: string) => {
    void command({ type: 'play', cardId: card.id, ...(color ? { color } : {}), ...(targetUserId ? { targetUserId } : {}), announce: sayJuno });
    setColorChoice(null); setMonarchChoice(null); setMonarchHoverTarget(null);
  };
  const cancelColor = () => { setColorChoice(null); colorTrigger.current?.focus(); };
  const cancelMonarch = () => { setMonarchChoice(null); setMonarchHoverTarget(null); monarchTrigger.current?.focus(); };
  const playerName = (person: JunoPerson | undefined) => person?.computer ? t('juno.botName', { number: person.computer }) : person?.nickname ?? person?.name ?? '';
  const teams = game.mode === 'duo' ? game.teams : null;
  const teamOf = (userId: string | undefined): 1 | 2 | undefined =>
    !userId || !teams ? undefined : teams.a.includes(userId) ? 1 : teams.b.includes(userId) ? 2 : undefined;
  const partnerId = junoPartnerId(game, selfId);
  const seat = (position: keyof typeof seats) => {
    const person = seats[position];
    const side = position === 'left' || position === 'right';
    const showPartnerHand = !!person && person.userId === partnerId && game.partnerHand.length > 0;
    const visibleCards = Math.min(10, person?.cardCount ?? 0);
    const opportunity = game.supportsReports && isPlayer && person?.userId !== selfId && person?.cardCount === 1 && !person.announced
      ? game.reportOpportunities?.find(window => window.targetUserId === person?.userId) : undefined;
    const reportControl = game.supportsReports && person && <div className="juno-report-anchor">{opportunity && <JunoReportButton
      opportunity={opportunity}
      observedAt={observedAt}
      resolutionMs={resolutionMs}
      disabled={disabled}
      label={t('juno.reportPlayer', { name: playerName(person) })}
      descriptionId={`${reportDescriptionId}-${position}`}
      onReport={() => void command({ type: 'report', targetUserId: opportunity.targetUserId, opportunityId: opportunity.id })}
    />}</div>;
    return <div key={position} data-seat={position} className={`juno-seat juno-seat-${position}${showPartnerHand ? ' juno-seat-partner' : ''}${person && game.memoryCurse?.targetUserId === person.userId ? ' juno-seat-memory' : ''}${person && game.intoxication?.targetUserId === person.userId ? ' juno-seat-intoxicated' : ''}${chosenMonarch && person && monarchHoverTarget === person.userId ? ' juno-seat-monarch-target' : ''}`}>
      {person ? <>
        {game.memoryCurse?.targetUserId === person.userId && <span className="sr-only">{t('juno.memory.affected', { name: playerName(person) })}</span>}
        {game.intoxication?.targetUserId === person.userId && <span className="sr-only">{t('juno.intoxicated.affected', { name: playerName(person) })}</span>}
        <div className="juno-player-controls"><JunoPlayerBadge person={person} spaceId={spaceId} self={person.userId === selfId}
          active={person.userId === game.currentPlayerId} next={person.userId === next?.userId} detail={t('juno.cardCount', { count: person.cardCount })} reportControl={reportControl} auras={!!(game.memoryEnabled || game.intoxicatedEnabled)} team={teamOf(person.userId)} />
          {person.announced && <span className="juno-called">{t('juno.name')}</span>}
        </div>
        {showPartnerHand ? <div className="juno-partner-hand" role="group" aria-label={t('juno.partnerHand')} tabIndex={0} style={fanStyle(game.partnerHand.length)}>
          {game.partnerHand.map(card => {
            const label = cardLabel(card);
            return <span key={card.id} className="juno-partner-card" role="img" aria-label={label} title={label}><JunoCard card={card} /></span>;
          })}
        </div> : person.userId !== selfId && <div className={`juno-opponent-cards${side ? ' juno-side-hand' : ''}`} aria-hidden="true">
          {Array.from({ length: visibleCards }, (_, i) => side
            ? <span key={i} className="juno-side-card" style={{ '--juno-card-tilt': `${(i - 3) * 3}deg` } as CSSProperties}><JunoCard back floured={i < (person?.flouredCardCount ?? 0)} /></span>
            : <JunoCard back key={i} floured={i < (person?.flouredCardCount ?? 0)} />)}
        </div>}
      </> : <span className="juno-empty-position" aria-label={t('juno.emptySeat')} />}
    </div>;
  };
  const movePlayer = game.players.find(p => p.userId === game.lastMove?.userId);
  const moveTarget = game.players.find(p => p.userId === game.lastMove?.targetUserId);
  const effectPlayer = game.lastMove?.type === 'report' ? moveTarget : movePlayer;
  const movePosition = Object.entries(seats).find(([, person]) => person?.userId === effectPlayer?.userId)?.[0] ?? 'top';
  return <div className={`juno-match${game.supportsReports ? ' juno-reports' : ''}${myTurn ? ' juno-my-turn' : ''}${blind ? ' juno-memory-active' : ''}${intoxicated ? ' juno-intoxicated-active' : ''}${game.stackDraw > 0 ? ' juno-stack-active' : ''}${doidocaoStage ? ` juno-doidocao-${doidocaoStage}` : ''}`}>
    <JunoEffects move={game.lastMove} position={movePosition} name={playerName(effectPlayer)} viewerId={selfId} stackDraw={game.stackDraw} topCardFace={game.topCard?.face} />
    <JunoMemoryEffects move={game.lastMove} players={game.players} viewerId={selfId} curse={game.memoryCurse} active={connected && !stale} />
    {game.intoxicatedEnabled && <JunoIntoxicatedEffects move={game.lastMove} players={game.players} viewerId={selfId} intoxication={game.intoxication} active={connected && !stale} />}
    <JunoPizzaEffects move={game.lastMove} players={game.players} direction={game.direction} viewerId={selfId} resolution={game.pizzaResolution} active={connected && !stale} startedAt={presentation.startedAt} onStop={presentation.onStop} />
    <JunoMonarchEffects move={game.lastMove} players={game.players} viewerId={selfId} active={connected && !stale} playerName={playerName} onSwapPulse={setMonarchPulse} />
    <JunoZikaEffects move={game.lastMove} players={game.players} viewerId={selfId} active={connected && !stale} playerName={playerName} onZikaHighlight={setZikaNewIds} />
    <JunoGalinhauvesEffects move={game.lastMove} players={game.players} viewerId={selfId} active={connected && !stale} playerName={playerName} onEggHighlight={setGalinhauvesNewIds} />
    {game.doidocaoEnabled && <JunoDoidocaoEffects move={game.lastMove} players={game.players} viewerId={selfId} resolution={game.doidocaoResolution} active={connected && !stale} />}
    {game.tigrinhoEnabled && <JunoTigrinhoEffects move={game.lastMove} players={game.players} viewerId={selfId} resolution={game.tigrinhoResolution} active={connected && !stale} playerName={playerName} faceLabel={faceLabel} />}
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
          : game.hand.map(card => <button key={card.id} data-card-id={card.id} type="button" className={`juno-hand-card${canPlay(card) ? ' juno-card-legal' : ''}${zikaNewSet.has(card.id) ? ' juno-hand-card-zika-new' : ''}${card.egg === 'heavy' ? ' juno-hand-card-egg-heavy' : ''}${galinhauvesNewSet.has(card.id) ? ' juno-hand-card-egg-new' : ''}`}
          disabled={disabled || !canPlay(card)} aria-label={t('juno.playCard', { card: cardLabel(card) })} title={cardLabel(card)}
          onClick={event => {
            if (card.egg === 'heavy') play(card);
            else if (card.face === 'monarch') {
              if (game.hand.length <= 1) play(card);
              else { monarchTrigger.current = event.currentTarget; setColorChoice(null); setMonarchChoice({ card, revision, gameId: game.id }); }
            } else if (card.color || card.face === 'memory' || card.face === 'intoxicated' || card.face === 'pizza' || card.face === 'zika' || card.face === 'galinhauves' || card.face === 'doidocao' || card.face === 'tigrinho') play(card);
            else { colorTrigger.current = event.currentTarget; setMonarchChoice(null); setColorChoice({ card, revision, gameId: game.id }); }
          }}><JunoCard card={card} />{intoxicated && <span className="juno-double-vision" aria-hidden="true"><JunoCard card={card} /></span>}</button>)}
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
}
