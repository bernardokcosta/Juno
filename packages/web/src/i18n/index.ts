import i18n, { type BackendModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import enLocale from '../locales/en.json';
import { availableLanguages, normalizeLanguage, supportedLanguages, type SupportedLanguage } from './languages';

export { availableLanguages, supportedLanguages, type SupportedLanguage };

type LocaleBundle = Record<string, Record<string, unknown>>;

const localeLoaders = import.meta.glob<{ default: LocaleBundle }>(['../locales/*.json', '!../locales/en.json']);
const loadedBundles = new Map<string, Promise<LocaleBundle>>();

function loadLocaleBundle(language: string): Promise<LocaleBundle> {
  const code = normalizeLanguage(language);
  if (code === 'en') return Promise.resolve(enLocale as LocaleBundle);
  const existing = loadedBundles.get(code);
  if (existing) return existing;
  const loader = localeLoaders[`../locales/${code}.json`];
  if (!loader) return Promise.resolve(enLocale as LocaleBundle);
  const promise = loader()
    .then((mod) => mod.default)
    .catch(() => enLocale as LocaleBundle);
  loadedBundles.set(code, promise);
  return promise;
}

const lazyLocaleBackend: BackendModule = {
  type: 'backend',
  init() {
    /* No-op */
  },
  read(language, namespace, callback) {
    void loadLocaleBundle(language).then(
      (bundle) => callback(null, bundle[namespace] ?? {}),
      (err) => callback(err instanceof Error ? err : new Error(String(err)), false),
    );
  },
};

void i18n
  .use(lazyLocaleBackend)
  .use(initReactI18next)
  .init({
    resources: { en: enLocale as LocaleBundle },
    partialBundledLanguages: true,
    lng: 'en',
    fallbackLng: 'en',
    ns: ['voice', 'common'],
    defaultNS: 'voice',
    interpolation: { escapeValue: false },
    react: {
      bindI18n: 'languageChanged loaded',
      bindI18nStore: 'added',
    },
  });

export default i18n;
