import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import {
  JUNO_MAX_PLAYERS,
  JUNO_MAX_DUO_PLAYERS,
  JUNO_MAX_SPECIAL_CARD_COPIES,
  JUNO_SPECIAL_CARD_COPIES,
  JUNO_SPECIAL_FACES,
  JUNO_SPECIAL_PRESETS,
  defaultJunoSpecialCounts,
  junoSpecialPresetOf,
  uniformJunoSpecialCounts,
  type JunoSpecialFace,
  type JunoSpecialPreset,
} from '@juno/engine';
import { useJunoStore } from '../../stores/junoStore';
import { useSpaceStore } from '../../stores/spaceStore';
import { useAuthStore } from '../../stores/authStore';
import { useFormatters } from '../../i18n/formatters';
import { JunoPlayerBadge } from './JunoPlayerBadge';
import { JunoCard } from './JunoCard';
import { JUNO_ASSETS } from './junoAssets';
import { Modal } from '../ui/Modal';

const SPECIAL_LABEL_KEYS: Record<JunoSpecialFace, string> = {
  memory: 'juno.faces.memory',
  intoxicated: 'juno.intoxicated.title',
  pizza: 'juno.pizza.title',
  monarch: 'juno.monarch.title',
  zika: 'juno.zika.title',
  galinhauves: 'juno.galinhauves.title',
  doidocao: 'juno.doidocao.title',
  tigrinho: 'juno.tigrinho.title',
};

const PRESET_OPTIONS: { id: JunoSpecialPreset | 'custom'; labelKey: string }[] = [
  { id: 'normal', labelKey: 'juno.options.presetNormal' },
  { id: 'crazy', labelKey: 'juno.options.presetCrazy' },
  { id: 'psycho', labelKey: 'juno.options.presetPsycho' },
  { id: 'custom', labelKey: 'juno.options.presetCustom' },
];

/** A fan with as many cards as the preset adds of each special; sliders for the custom mix. */
function PresetIcon({ preset }: { preset: JunoSpecialPreset | 'custom' }) {
  if (preset === 'custom') {
    return <svg className="juno-preset-icon" viewBox="0 0 48 30" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M11 7h12M31 7h6M11 15h3M22 15h15M11 23h15M34 23h3" />
      <circle cx="27" cy="7" r="3.2" /><circle cx="18" cy="15" r="3.2" /><circle cx="30" cy="23" r="3.2" />
    </svg>;
  }
  const cards = JUNO_SPECIAL_PRESETS[preset];
  const step = cards > 1 ? Math.min(16, 84 / (cards - 1)) : 0;
  return <svg className="juno-preset-icon" viewBox="0 0 48 30" aria-hidden="true">
    {Array.from({ length: cards }, (_, i) => (
      <rect key={i} className="juno-preset-card" {...(cards === 1 ? { x: 16.5, y: 3, width: 15, height: 23 } : { x: 18.5, y: 4, width: 11, height: 17 })} rx="2.2"
        transform={`rotate(${(i - (cards - 1) / 2) * step} 24 30)`} />
    ))}
  </svg>;
}

export function JunoLobby({ onRanking }: { onRanking: () => void }) {
  const { t } = useTranslation(['voice', 'common']);
  const { formatNumber, formatList } = useFormatters();
  const { snapshot, target, context, connected, pending, stale, loading, command } = useJunoStore(
    useShallow(s => ({
      snapshot: s.snapshot,
      target: s.target,
      context: s.context,
      connected: s.connected,
      pending: s.pending,
      stale: s.stale,
      loading: s.loading,
      command: s.command,
    })),
  );
  const supportsRanking = context?.capabilities.ranking ?? false;
  const [optionsOpen, setOptionsOpen] = useState(false);
  // Keeps the per-card steppers open while the host edits, even if the mix happens to match a preset.
  const [customOpen, setCustomOpen] = useState(false);
  const closeOptions = () => {
    setOptionsOpen(false);
    setCustomOpen(false);
  };
  const self = useAuthStore(s => s.user);
  const spaceId = useSpaceStore(s => target ? s.spaceChannelIndex.get(target.channelId)?.spaceId ?? '' : '');
  const game = snapshot?.game;
  const options = game?.options;
  const supportsDuos = snapshot?.supportsDuos === true;
  const isDuo = supportsDuos && options?.mode === 'duo';
  const isHost = !!game && target?.userId === game.hostId;
  const isPlayer = !!game?.players.some(p => p.userId === target?.userId);
  const disabled = !connected || pending || stale || !snapshot;
  const optionsDisabled = disabled || !isHost;
  const specialCounts = options?.specialCounts ?? defaultJunoSpecialCounts(options?.specials ?? true);
  const totalSpecialCards = options?.specials
    ? JUNO_SPECIAL_FACES.reduce((sum, face) => sum + (specialCounts[face] ?? JUNO_SPECIAL_CARD_COPIES), 0)
    : 0;
  const totalDeckCards = 108 + totalSpecialCards;
  const updateSpecialCount = (face: JunoSpecialFace, nextCount: number) => {
    const clamped = Math.max(0, Math.min(JUNO_MAX_SPECIAL_CARD_COPIES, nextCount));
    // With specials off every stepper reads 0, so adding one card must not bring the others back.
    void command({ type: 'options', specialCounts: { ...(options?.specials ? {} : uniformJunoSpecialCounts(0)), [face]: clamped } });
  };
  const selectedPreset = customOpen ? 'custom' : options?.specials ? junoSpecialPresetOf(specialCounts) ?? 'custom' : null;
  const selectPreset = (preset: JunoSpecialPreset | 'custom') => {
    setCustomOpen(preset === 'custom');
    if (preset !== 'custom') void command({ type: 'options', specialCounts: uniformJunoSpecialCounts(JUNO_SPECIAL_PRESETS[preset]) });
  };
  // Older hosts never advertise six seats; until a snapshot says otherwise, offer the full table.
  // Duos lobbies cap at four seats for two fixed pairs.
  const maxSeats = !game ? JUNO_MAX_PLAYERS : isDuo ? JUNO_MAX_DUO_PLAYERS
    : snapshot?.supportsSix === true ? JUNO_MAX_PLAYERS : 4;
  return <div className="juno-lobby">
    {!game && self && <div className="juno-lobby-identity"><JunoPlayerBadge person={{ userId: self.id, name: self.displayName ?? self.username,
      user: self }} spaceId={spaceId} self /></div>}
    <img className="juno-main-logo" src={JUNO_ASSETS.logo} alt={t('juno.name')} />
    <h2>{game ? t('juno.lobbyTitle') : t('juno.invitation')}</h2>
    <p className="sr-only">{game ? t('juno.lobbyHint') : t('juno.description')}</p>
    {game && <div className="juno-lobby-players" aria-label={t('juno.players')}>
      {game.players.map(player => <div className="juno-lobby-seat" key={player.userId}>
        <JunoPlayerBadge person={player} spaceId={spaceId}
          self={player.userId === target?.userId} detail={player.userId === game.hostId ? t('juno.host') : player.computer ? undefined : t('juno.ready')} />
        {player.computer && target?.userId === game.hostId && game.supportsBots && <button type="button" className="juno-remove-bot"
          aria-label={t('juno.removeBot', { name: t('juno.botName', { number: player.computer }) })} disabled={disabled}
          onClick={() => void command({ type: 'removeBot', botId: player.userId })}>×</button>}
      </div>)}
      {Array.from({ length: Math.max(0, maxSeats - game.players.length) }, (_, i) => game.supportsBots && target?.userId === game.hostId
        ? <button type="button" className="juno-seat-empty" key={i} aria-label={t('juno.addBot')} title={t('juno.addBot')}
          disabled={disabled} onClick={() => void command({ type: 'addBot' })}><span aria-hidden="true">＋</span></button>
        : <div className="juno-seat-empty" key={i} aria-label={t('juno.emptySeat')}><span aria-hidden="true">＋</span></div>)}
    </div>}
    {game && options && game.phase === 'lobby' && snapshot?.supportsOptions === true && <>
      {supportsRanking && <button type="button" className="juno-secondary juno-options-toggle" disabled={disabled} onClick={() => setOptionsOpen(true)}>{t('juno.options.title')}</button>}
      <Modal isOpen={optionsOpen} onClose={closeOptions} maxWidth="max-w-lg" mobileStyle="sheet">
        <div className="juno-options" role="dialog" aria-modal="true" aria-label={t('juno.options.title')}>
          <div className="juno-options-heading">
            <div className="juno-options-title-group">
              <h2>{t('juno.options.title')}</h2>
              <span className="juno-options-deck-pill">{t('juno.cardCount', { count: totalDeckCards })}</span>
            </div>
            <button type="button" onClick={closeOptions} className="juno-settings-close" aria-label={t('common:actions.close')}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          {supportsDuos && (
            <section className="juno-options-card">
              <span className="juno-options-section-label">{t('juno.options.mode')}</span>
              <div className="juno-mode-segment" role="radiogroup" aria-label={t('juno.options.mode')}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!isDuo}
                  disabled={optionsDisabled}
                  className={`juno-mode-option${!isDuo ? ' juno-mode-option-active' : ''}`}
                  onClick={() => void command({ type: 'options', mode: 'single' })}
                >
                  {t('juno.options.single')}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={isDuo}
                  disabled={optionsDisabled || game.players.length > JUNO_MAX_DUO_PLAYERS}
                  className={`juno-mode-option${isDuo ? ' juno-mode-option-active' : ''}`}
                  onClick={() => void command({ type: 'options', mode: 'duo' })}
                >
                  {t('juno.options.duos')}
                </button>
              </div>
              <p className="juno-options-hint">{t('juno.options.duosHint')}</p>
              {isDuo && game.players.length >= 2 && (
                <p className="juno-options-teams">
                  {t('juno.teamA')}: {game.players.slice(0, 2).map(p => p.computer ? t('juno.botName', { number: p.computer }) : p.nickname ?? p.name).join(' · ')}
                  {' — '}{t('juno.teamB')}: {(game.players.slice(2, 4).map(p => p.computer ? t('juno.botName', { number: p.computer }) : p.nickname ?? p.name).join(' · ') || '…')}
                </p>
              )}
            </section>
          )}

          <section className="juno-options-card">
            <label className="juno-option-row">
              <span className="juno-option-copy">
                <strong>{t('juno.options.stacking')}</strong>
                <span>{t('juno.options.stackingHint')}</span>
              </span>
              <span className="juno-switch">
                <input
                  type="checkbox"
                  checked={options.stacking}
                  disabled={optionsDisabled}
                  onChange={event => void command({ type: 'options', stacking: event.target.checked })}
                />
                <span className="juno-switch-track" aria-hidden="true" />
              </span>
            </label>
          </section>

          <section className="juno-options-card">
            <label className="juno-option-row">
              <span className="juno-option-copy">
                <strong>{t('juno.options.specials')}</strong>
                <span>{t('juno.options.specialsHint', { cards: formatList(JUNO_SPECIAL_FACES.map(face => t(SPECIAL_LABEL_KEYS[face]))) })}</span>
              </span>
              <span className="juno-switch">
                <input
                  type="checkbox"
                  checked={options.specials}
                  disabled={optionsDisabled}
                  onChange={event => {
                    setCustomOpen(false);
                    void command({ type: 'options', specials: event.target.checked });
                  }}
                />
                <span className="juno-switch-track" aria-hidden="true" />
              </span>
            </label>

            <div className={`juno-presets${selectedPreset === null ? ' juno-presets-off' : ''}`} role="radiogroup" aria-label={t('juno.options.presets')}>
              {PRESET_OPTIONS.map(({ id, labelKey }) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={selectedPreset === id}
                  disabled={optionsDisabled}
                  className={`juno-preset juno-preset-${id}${selectedPreset === id ? ' juno-preset-active' : ''}`}
                  onClick={() => selectPreset(id)}
                >
                  <PresetIcon preset={id} />
                  <strong>{t(labelKey)}</strong>
                  <span>{id === 'custom' ? t('juno.options.presetCustomHint') : t('juno.options.presetEach', { count: JUNO_SPECIAL_PRESETS[id] })}</span>
                </button>
              ))}
            </div>

            {selectedPreset === 'custom' && <div className={`juno-specials-grid${!options.specials ? ' juno-specials-grid-off' : ''}`}>
              {JUNO_SPECIAL_FACES.map(face => {
                const count = options.specials ? (specialCounts[face] ?? JUNO_SPECIAL_CARD_COPIES) : 0;
                const active = count > 0;
                const label = t(SPECIAL_LABEL_KEYS[face]);
                return (
                  <div key={face} className={`juno-special-item${active ? ' juno-special-item-active' : ''}`}>
                    <div className="juno-special-thumb" aria-hidden="true">
                      <JunoCard card={{ id: `opt-${face}`, color: null, face }} />
                    </div>
                    <div className="juno-special-meta">
                      <span className="juno-special-name" title={label}>{label}</span>
                      <div className="juno-special-controls">
                        <div className="juno-stepper" role="group" aria-label={label}>
                          <button
                            type="button"
                            className="juno-stepper-btn"
                            aria-label={`− ${label}`}
                            disabled={optionsDisabled || count <= 0}
                            onClick={() => updateSpecialCount(face, count - 1)}
                          >
                            −
                          </button>
                          <output className="juno-stepper-value">{formatNumber(count)}</output>
                          <button
                            type="button"
                            className="juno-stepper-btn"
                            aria-label={`+ ${label}`}
                            disabled={optionsDisabled || count >= JUNO_MAX_SPECIAL_CARD_COPIES}
                            onClick={() => updateSpecialCount(face, count + 1)}
                          >
                            +
                          </button>
                        </div>
                        <label className="juno-switch juno-switch-sm">
                          <input
                            type="checkbox"
                            checked={active}
                            disabled={optionsDisabled}
                            aria-label={label}
                            onChange={event => updateSpecialCount(face, event.target.checked ? JUNO_SPECIAL_CARD_COPIES : 0)}
                          />
                          <span className="juno-switch-track" aria-hidden="true" />
                        </label>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>}
          </section>
        </div>
      </Modal>
    </>}
    <div className="juno-menu-actions">
      {!game ? loading && !snapshot ? <p role="status">{t('common:states.loading')}</p>
        : <button type="button" className="juno-primary" disabled={disabled} onClick={() => void command({ type: 'create' })}>{t('juno.create')}</button>
        : target?.userId === game.hostId ? <button type="button" className="juno-primary" disabled={disabled || game.players.length < 2 || (isDuo && game.players.length !== JUNO_MAX_DUO_PLAYERS)} onClick={() => void command({ type: 'start' })}>{t('juno.start')}</button>
          : !isPlayer ? <button type="button" className="juno-primary" disabled={disabled || game.players.length >= maxSeats} onClick={() => void command({ type: 'join' })}>{game.players.length >= maxSeats ? t('juno.full') : t('juno.join')}</button>
            : <p role="status">{t('juno.waitingHost')}</p>}
      {supportsRanking
        ? <button type="button" className="juno-secondary" onClick={onRanking}>{t('juno.rankingTitle')}</button>
        : game && options && game.phase === 'lobby' && snapshot?.supportsOptions === true && (
          <button type="button" className="juno-secondary" disabled={disabled} onClick={() => setOptionsOpen(true)}>{t('juno.options.title')}</button>
        )}
    </div>
    {game && <p className="sr-only">{t('juno.seats', { occupied: game.players.length, max: maxSeats })}</p>}
    <div className="juno-lobby-cards" aria-hidden="true"><JunoCard card={{ id: 'decoration', color: 'coral', face: '5' }} />
      <JunoCard card={{ id: 'decoration', color: 'mint', face: '2' }} /><JunoCard card={{ id: 'decoration', color: 'sky', face: '4' }} />
      <JunoCard card={{ id: 'decoration', color: null, face: 'draw4' }} /></div>
  </div>;
}
