import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useJunoStore, type JunoTarget } from '../../stores/junoStore';
import { describeError } from '../../i18n/errors';
import { JunoLobby } from './JunoLobby';
import { JUNO_ASSETS } from './junoAssets';
import { JunoLocale, useJunoLanguage } from './JunoLocale';
import { useJunoMusicView } from './JunoMusic';
import { JunoRules, junoRulesGame } from './JunoRules';
import { JunoBackdrop } from './JunoBackdrop';
import { useScreenWakeLock } from '../../hooks/useScreenWakeLock';
import './juno.css';

const JunoMatch = lazy(() => import('./JunoMatch').then(m => ({ default: m.JunoMatch })));
const JunoResult = lazy(() => import('./JunoResult').then(m => ({ default: m.JunoResult })));
const JunoRanking = lazy(() => import('./JunoRanking').then(m => ({ default: m.JunoRanking })));
const JunoSettings = lazy(() => import('./JunoSettings').then(m => ({ default: m.JunoSettings })));

export function JunoTable() {
  return <JunoLocale><JunoTableContent /></JunoLocale>;
}
function JunoTableContent() {
  const { t, i18n } = useTranslation(['voice', 'common']);
  // Only what the frame around the table shows: the cards, the counts and the clock are read further down.
  const { target, hostContext, connected, error, hasGame, gameId, phase, practice, isPlayer, backdropColor } = useJunoStore(
    useShallow(s => {
      const game = s.snapshot?.game;
      const isPlayer = !!game?.players.some(p => p.userId === s.target?.userId);
      const blinded = isPlayer && game?.memoryCurse?.targetUserId === s.target?.userId;
      return {
        target: s.target,
        hostContext: s.context,
        connected: s.connected,
        error: s.error,
        hasGame: !!game,
        gameId: game?.id,
        phase: game?.phase,
        practice: !!game?.practice,
        isPlayer,
        backdropColor: game?.phase === 'playing' && !blinded ? game.color : null,
      };
    }),
  );
  const rulesGame = useJunoStore(useShallow(s => s.snapshot?.game ? junoRulesGame(s.snapshot.game) : null));
  const supports = useJunoStore(
    useShallow(({ snapshot }) => ({
      supportsMemory: snapshot?.supportsMemory,
      supportsIntoxicated: snapshot?.supportsIntoxicated,
      supportsPizza: snapshot?.supportsPizza,
      supportsMonarch: snapshot?.supportsMonarch,
      supportsZika: snapshot?.supportsZika,
      supportsGalinhauves: snapshot?.supportsGalinhauves,
      supportsDoidocao: snapshot?.supportsDoidocao,
      supportsTigrinho: snapshot?.supportsTigrinho,
    })),
  );
  const supportsRanking = hostContext?.capabilities.ranking ?? false;
  const isStandalone = hostContext?.mode === 'standalone';
  const table = useRef<HTMLElement>(null);
  useJunoMusicView(table, target);
  useScreenWakeLock(isStandalone && connected && hasGame && phase !== 'finished');
  // Inside Veyvox the frame may neither hold the screen on nor go fullscreen by itself: the host does both.
  const transport = useJunoStore(s => s.transport);
  const immersive = hasGame && phase !== 'lobby';
  const keepAwake = hasGame && phase !== 'finished';
  useEffect(() => transport?.setPresentation?.({ immersive, keepAwake }), [transport, immersive, keepAwake]);
  const context = target ? `${target.userId}:${target.origin}:${target.channelId}` : '';
  const leaveContext = isPlayer ? `${context}:${gameId ?? ''}` : null;
  const [leave, setLeave] = useState<{ context: string; gameId: string; revision: number } | null>(null);
  if (leave && leave.context !== leaveContext) setLeave(null);
  const leaveBlocked = useJunoStore(s => leave !== null && (!s.connected || s.pending || s.stale));
  const [rankingContext, setRankingContext] = useState<string | null>(null);
  const leaveTrigger = useRef<HTMLButtonElement>(null);
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const [settingsTarget, setSettingsTarget] = useState<JunoTarget | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const roomCode = isStandalone ? hostContext?.roomId ?? '' : '';
  const copyRoomCode = () => {
    if (!roomCode) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomCode)}`;
    void navigator.clipboard?.writeText(shareUrl).then(() => {
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 2_000);
    });
  };
  const rankingOpen = !!target && rankingContext === context;
  const { language: gameLanguage, dir: gameDir } = useJunoLanguage();
  return <section ref={table} className={`juno-table${hostContext?.immersive ? ' juno-immersive' : ''}${hostContext?.visible === false ? ' juno-offscreen' : ''}`} aria-label={t('juno.name')} lang={gameLanguage} dir={gameDir}
    onClickCapture={event => {
      if (!(event.target instanceof Element)) return;
      const control = event.target.closest('button,summary');
      if (!control || control.matches(':disabled,[aria-disabled="true"]')) return;
      useJunoStore.getState().playFeedback?.(control.classList.contains('juno-hand-card') ? 'select' : 'button');
    }}>
    <JunoBackdrop activeColor={backdropColor} variant="table" reducedMotionOverride={hostContext?.reducedMotion} paused={hostContext?.visible === false} />
    <header className="juno-header">
      <div className="juno-header-brand"><img className="juno-header-logo" src={JUNO_ASSETS.logo} alt={t('juno.name')} />
        {practice && <span className="juno-practice" title={t('juno.practiceHint')}>{t('juno.practice')}</span>}</div>
      <div className="juno-header-actions">
        {isStandalone && roomCode && <button type="button" className="juno-room-code-btn inline-flex items-center gap-1.5 rounded-full px-3 h-9 text-xs font-semibold text-white bg-[#0b1024]/85 hover:bg-[#171f42]/95 border border-white/25 hover:border-white/50 shadow-md backdrop-blur-md transition-colors"
          aria-label={codeCopied ? 'Copied!' : `Copy room code ${roomCode}`}
          title={codeCopied ? 'Link copiado!' : 'Copiar link da sala'}
          onClick={copyRoomCode}>
          <span className="font-mono tracking-widest">{roomCode}</span>
          {codeCopied ? (
            <svg className="w-3.5 h-3.5 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M5 13l4 4L19 7" /></svg>
          ) : (
            <svg className="w-3.5 h-3.5 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
          )}
        </button>}
        <JunoRules key={context} game={rulesGame} {...supports} />
        {supportsRanking && !rankingOpen && immersive && <button type="button" className="juno-icon-button glass" aria-label={t('juno.rankingTitle')} title={t('juno.rankingTitle')} onClick={() => setRankingContext(context)}>
          <svg className="juno-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 20V12h4v8m2 0V4h4v16m2 0v-8h4v8M3 20h18" /></svg></button>}
        <button ref={settingsTrigger} type="button" className="juno-icon-button juno-settings-button glass" aria-label={t('juno.settings.title')} title={t('juno.settings.title')} onClick={() => setSettingsTarget(target)}>
          <svg className="juno-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M10 3h4l.6 2.4 1.5 .9 2.4 -.7 2 3.5 -1.8 1.7v2.4l1.8 1.7 -2 3.5 -2.4 -.7 -1.5 .9L14 21h-4l-.6 -2.4 -1.5 -.9 -2.4 .7 -2 -3.5 1.8 -1.7v-2.4l-1.8 -1.7 2 -3.5 2.4 .7 1.5 -.9L10 3Z" /><circle cx="12" cy="12" r="3" /></svg>
        </button>
        {isPlayer && <button ref={leaveTrigger} type="button" className="juno-icon-button glass" aria-label={t('juno.leave')} title={t('juno.leave')} onClick={() => {
          const snapshot = useJunoStore.getState().snapshot;
          if (!leave && leaveContext && snapshot?.game) setLeave({ context: leaveContext, gameId: snapshot.game.id, revision: snapshot.revision });
        }}>
          <svg className="juno-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M10 4H4v16h6m4-12 4 4-4 4m-6-4h12" /></svg></button>}
        {!isStandalone && <button type="button" className="juno-icon-button juno-mosaic-button glass" aria-label={t('juno.mosaic')} title={t('juno.mosaic')} onClick={() => useJunoStore.getState().setOpen(false)}>
          <svg className="juno-action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg></button>}
      </div>
    </header>
    {!!target && settingsTarget === target && (
      <Suspense fallback={null}>
        <JunoSettings trigger={settingsTrigger} onClose={() => setSettingsTarget(null)} />
      </Suspense>
    )}
    {!connected && <p className="juno-notice" role="status">{t('juno.reconnecting')}</p>}
    {!!error && <div className="juno-error" role="alert"><span>{describeError(error, i18n)}</span>
      <button type="button" className="juno-text-button" onClick={() => void useJunoStore.getState().load()}>{t('common:actions.retry')}</button></div>}
    {leave && leave.context === leaveContext && <div className="juno-notice juno-leave-bar glass" role="group" aria-label={t('juno.leaveConfirm')}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); setLeave(null); leaveTrigger.current?.focus(); } }}>
      <span className="juno-notice-text">{t('juno.leaveConfirm')}</span>
      <div className="juno-notice-actions">
        <button type="button" className="juno-text-button juno-danger-button" disabled={leaveBlocked} onClick={() => {
          const current = useJunoStore.getState();
          if (current.target === target && current.snapshot?.game?.id === leave.gameId
            && current.snapshot.game.players.some(player => player.userId === target?.userId)) {
            void current.command({ type: 'leave', gameId: leave.gameId, revision: leave.revision });
          }
        }}>{t('juno.leave')}</button>
        <button type="button" autoFocus className="juno-text-button" onClick={() => { setLeave(null); leaveTrigger.current?.focus(); }}>{t('common:actions.cancel')}</button>
      </div>
    </div>}
    <div className="juno-content">
      <Suspense fallback={null}>
        {rankingOpen ? <JunoRanking key={context} onBack={() => setRankingContext(null)} />
          : !immersive ? <JunoLobby onRanking={() => setRankingContext(context)} />
            : phase === 'finished' ? <JunoResult /> : <JunoMatch key={`${context}:${gameId}`} />}
      </Suspense>
    </div>
  </section>;
}
