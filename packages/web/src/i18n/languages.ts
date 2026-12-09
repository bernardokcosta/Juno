export type SupportedLanguage = 'en' | 'pt';

export interface LanguageEntry {
  code: SupportedLanguage;
  nativeName: string;
}

export const supportedLanguages: readonly LanguageEntry[] = [
  { code: 'en', nativeName: 'English' },
  { code: 'pt', nativeName: 'Português' },
];

export const availableLanguages: readonly LanguageEntry[] = supportedLanguages;

export function isSupportedLanguage(value: unknown): value is SupportedLanguage {
  return value === 'en' || value === 'pt';
}

export function normalizeLanguage(value: string | undefined | null): SupportedLanguage {
  const base = (value ?? '').toLowerCase().split('-')[0];
  return base === 'pt' ? 'pt' : 'en';
}

export function getLanguageDirection(_lang: string): 'ltr' | 'rtl' {
  return 'ltr';
}
