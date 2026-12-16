import { beforeAll, describe, expect, it } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { useTranslation } from 'react-i18next';
import appI18n from '../../i18n';
import { useJunoPreferences } from '../../stores/junoPreferences';
import { JunoLocale } from './JunoLocale';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

function SampleLabel() {
  const { t } = useTranslation('voice');
  return <span data-testid="title">{t('juno.settings.title')}</span>;
}

describe('JunoLocale', () => {
  it('renders host language immediately when preference is auto and locale was lazy-loaded', async () => {
    useJunoPreferences.setState({ language: 'auto' });
    await appI18n.changeLanguage('pt');

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <JunoLocale>
          <SampleLabel />
        </JunoLocale>,
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(container.querySelector('[data-testid="title"]')?.textContent).toBe('Configurações do Juno');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('updates to host language when appI18n switches language after JunoLocale mounts', async () => {
    useJunoPreferences.setState({ language: 'auto' });
    await appI18n.changeLanguage('en');

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <JunoLocale>
          <SampleLabel />
        </JunoLocale>,
      );
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(container.querySelector('[data-testid="title"]')?.textContent).toBe('Juno settings');

    await act(async () => {
      await appI18n.changeLanguage('pt');
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(container.querySelector('[data-testid="title"]')?.textContent).toBe('Configurações do Juno');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('resolves properly when JunoLocale mounts concurrently with an unawaited lazy changeLanguage', async () => {
    useJunoPreferences.setState({ language: 'auto' });
    await appI18n.changeLanguage('en');

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      void appI18n.changeLanguage('es');
      root.render(
        <JunoLocale>
          <SampleLabel />
        </JunoLocale>,
      );
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(container.querySelector('[data-testid="title"]')?.textContent).not.toBe('Juno settings');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
