import type { i18n as I18nInstance } from 'i18next';
import { TransportError } from '../transport/types';

export function describeError(error: unknown, i18n: I18nInstance): string {
  if (error instanceof TransportError && error.code) {
    const key = `errors:${error.code}`;
    if (i18n.exists(key)) return i18n.t(key);
  }
  if (error instanceof Error && error.message) return error.message;
  return i18n.t('errors:unknown', { defaultValue: 'Unexpected error' });
}
