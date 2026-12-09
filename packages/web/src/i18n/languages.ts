export const supportedLanguages = [
  { code: 'en', nativeName: 'English', dir: 'ltr', released: true },
  { code: 'ru', nativeName: 'Русский', dir: 'ltr', released: true },
  { code: 'de', nativeName: 'Deutsch', dir: 'ltr', released: true },
  { code: 'pt', nativeName: 'Português (Brasil)', dir: 'ltr', released: true },
  { code: 'zh', nativeName: '简体中文', dir: 'ltr', released: true },
  { code: 'es', nativeName: 'Español', dir: 'ltr', released: true },
  { code: 'fr', nativeName: 'Français', dir: 'ltr', released: true },
  { code: 'it', nativeName: 'Italiano', dir: 'ltr', released: true },
  { code: 'uk', nativeName: 'Українська', dir: 'ltr', released: true },
  { code: 'pl', nativeName: 'Polski', dir: 'ltr', released: true },
  { code: 'nl', nativeName: 'Nederlands', dir: 'ltr', released: true },
  { code: 'sv', nativeName: 'Svenska', dir: 'ltr', released: true },
  { code: 'da', nativeName: 'Dansk', dir: 'ltr', released: true },
  { code: 'nb', nativeName: 'Norsk (bokmål)', dir: 'ltr', released: true },
  { code: 'fi', nativeName: 'Suomi', dir: 'ltr', released: true },
  { code: 'cs', nativeName: 'Čeština', dir: 'ltr', released: true },
  { code: 'ro', nativeName: 'Română', dir: 'ltr', released: true },
  { code: 'tr', nativeName: 'Türkçe', dir: 'ltr', released: true },
  { code: 'ar', nativeName: 'العربية', dir: 'rtl', released: true },
  { code: 'hi', nativeName: 'हिन्दी', dir: 'ltr', released: true },
  { code: 'id', nativeName: 'Bahasa Indonesia', dir: 'ltr', released: true },
  { code: 'vi', nativeName: 'Tiếng Việt', dir: 'ltr', released: true },
  { code: 'th', nativeName: 'ไทย', dir: 'ltr', released: true },
  { code: 'ja', nativeName: '日本語', dir: 'ltr', released: true },
  { code: 'ko', nativeName: '한국어', dir: 'ltr', released: true },
] as const satisfies readonly { code: string; nativeName: string; dir: 'ltr' | 'rtl'; released: boolean }[];

export type SupportedLanguage = (typeof supportedLanguages)[number]['code'];

export const availableLanguages = supportedLanguages.filter((l) => l.released);

const supportedCodes = new Set<string>(supportedLanguages.map((l) => l.code));

export function isSupportedLanguage(value: unknown): value is SupportedLanguage {
  return typeof value === 'string' && supportedCodes.has(value);
}

export function normalizeLanguage(value: string | undefined | null): SupportedLanguage {
  const raw = (value ?? '').toLowerCase().trim();
  const base = raw.split('-')[0] ?? '';
  if (base === 'no' || base === 'nn') return 'nb';
  if (isSupportedLanguage(base)) return base;
  return 'en';
}

export function getLanguageDirection(lang: string): 'ltr' | 'rtl' {
  const code = normalizeLanguage(lang);
  return supportedLanguages.find((l) => l.code === code)?.dir ?? 'ltr';
}
