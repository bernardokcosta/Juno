import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '../locales/en.json';
import pt from '../locales/pt.json';
import { availableLanguages, supportedLanguages, type SupportedLanguage } from './languages';

export { availableLanguages, supportedLanguages, type SupportedLanguage };

void i18n.use(initReactI18next).init({
  resources: {
    en: { voice: en.voice, common: en.common, errors: en.errors },
    pt: { voice: pt.voice, common: pt.common, errors: pt.errors },
  },
  lng: 'en',
  fallbackLng: 'en',
  defaultNS: 'voice',
  interpolation: { escapeValue: false },
});

export default i18n;
