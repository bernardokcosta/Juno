import { create } from 'zustand';
import { availableLanguages, isSupportedLanguage, type SupportedLanguage } from '../i18n/languages';
import { JUNO_DUBBINGS, type JunoDubbingLanguage } from '../components/games/junoAssets';
import type { JunoStorageBridge } from '../transport/types';

export interface JunoPreferences {
  language: 'auto' | SupportedLanguage;
  dubbingLanguage: 'auto' | JunoDubbingLanguage;
  effectsVolume: number;
  musicVolume: number;
}

export const DEFAULT_JUNO_PREFERENCES: JunoPreferences = {
  language: 'auto',
  dubbingLanguage: 'auto',
  effectsVolume: 100,
  musicVolume: 100,
};

const clampVol = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value))) : 100;

export function normalizeJunoPreferences(value: unknown): JunoPreferences {
  const p = value && typeof value === 'object' ? (value as Partial<Record<keyof JunoPreferences, unknown>>) : {};
  return {
    language:
      isSupportedLanguage(p.language) && availableLanguages.some(l => l.code === p.language)
        ? p.language
        : 'auto',
    dubbingLanguage:
      typeof p.dubbingLanguage === 'string' && Object.hasOwn(JUNO_DUBBINGS, p.dubbingLanguage)
        ? (p.dubbingLanguage as JunoDubbingLanguage)
        : 'auto',
    effectsVolume: clampVol(p.effectsVolume),
    musicVolume: clampVol(p.musicVolume),
  };
}

let activeStorage: JunoStorageBridge | null = null;

function persistPrefs(prefs: JunoPreferences): void {
  const serialized = JSON.stringify({ state: prefs, version: 0 });
  if (activeStorage) {
    void activeStorage.set('preferences', serialized);
    return;
  }
  try {
    localStorage.setItem('backspace-juno-preferences', serialized);
  } catch {
    /* Storage may be unavailable in opaque sandbox. */
  }
}

interface State extends JunoPreferences {
  hydrated: boolean;
  bindStorage: (storage: JunoStorageBridge) => Promise<void>;
  setLanguage: (language: JunoPreferences['language']) => void;
  setDubbingLanguage: (language: JunoPreferences['dubbingLanguage']) => void;
  setEffectsVolume: (value: number) => void;
  setMusicVolume: (value: number) => void;
}

export const useJunoPreferences = create<State>()((set, get) => ({
  ...DEFAULT_JUNO_PREFERENCES,
  hydrated: false,
  bindStorage: async (storage) => {
    activeStorage = storage;
    try {
      const raw = await storage.get('preferences');
      if (raw) {
        const parsed = JSON.parse(raw) as { state?: unknown } | unknown;
        const candidate = parsed && typeof parsed === 'object' && 'state' in parsed
          ? (parsed as { state?: unknown }).state
          : parsed;
        set({ ...normalizeJunoPreferences(candidate), hydrated: true });
        return;
      }
    } catch {
      /* Fallback to defaults */
    }
    set({ hydrated: true });
  },
  setLanguage: (language) => {
    const next = normalizeJunoPreferences({ ...get(), language: isSupportedLanguage(language) ? language : 'auto' });
    set(next);
    persistPrefs(next);
  },
  setDubbingLanguage: (dubbingLanguage) => {
    const next = normalizeJunoPreferences({ ...get(), dubbingLanguage });
    set(next);
    persistPrefs(next);
  },
  setEffectsVolume: (value) => {
    const next = normalizeJunoPreferences({ ...get(), effectsVolume: clampVol(value) });
    set(next);
    persistPrefs(next);
  },
  setMusicVolume: (value) => {
    const next = normalizeJunoPreferences({ ...get(), musicVolume: clampVol(value) });
    set(next);
    persistPrefs(next);
  },
}));
