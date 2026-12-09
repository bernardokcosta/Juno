import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { availableLanguages, supportedLanguages, type SupportedLanguage } from './languages';

export { availableLanguages, supportedLanguages, type SupportedLanguage };

import type { Resource } from 'i18next';

type LocaleBundle = Record<string, Record<string, unknown>>;

const localeModules = import.meta.glob<{ default: LocaleBundle }>('../locales/*.json', { eager: true });

const resources: Resource = {};
for (const [filePath, mod] of Object.entries(localeModules)) {
  const match = /\/([^/]+)\.json$/.exec(filePath);
  if (match && match[1]) {
    resources[match[1]] = mod.default;
  }
}

void i18n.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  defaultNS: 'voice',
  interpolation: { escapeValue: false },
});

export default i18n;
