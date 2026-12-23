import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

export function useFormatters() {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language ?? 'en';
  return useMemo(() => {
    const nf = new Intl.NumberFormat(locale);
    const pf = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
    const lf = new Intl.ListFormat(locale, { type: 'conjunction' });
    return {
      formatNumber: (value: number) => nf.format(value),
      formatPercent: (value: number) => pf.format(value / 100),
      formatList: (values: string[]) => lf.format(values),
      formatDuration: (seconds: number) => {
        const s = Math.max(0, Math.ceil(seconds));
        const mins = Math.floor(s / 60);
        const rem = s % 60;
        return mins > 0 ? `${mins}:${String(rem).padStart(2, '0')}` : `${rem}s`;
      },
    };
  }, [locale]);
}
