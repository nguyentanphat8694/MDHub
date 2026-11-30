import React, { createContext, useContext, useEffect, useState } from 'react';
import { translations, type Locale, type TranslationKey } from './translations';

interface I18nContextValue {
  locale: Locale;
  toggleLocale: () => void;
  setLocale: (next: Locale) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const STORAGE_KEY = 'mdhub:locale';

const I18nContext = createContext<I18nContextValue>({
  locale: 'vi',
  toggleLocale: () => {},
  setLocale: () => {},
  t: (key) => translations.vi[key],
});

function getInitialLocale(): Locale {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'vi') return saved;
  } catch {
    // ignore storage errors
  }
  return 'vi';
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(getInitialLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // ignore storage errors
    }
  }, [locale]);

  const toggleLocale = () => {
    setLocale((prev) => (prev === 'vi' ? 'en' : 'vi'));
  };

  const t = (key: TranslationKey, vars?: Record<string, string | number>): string => {
    let text: string = translations[locale][key] ?? translations.vi[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return text;
  };

  return (
    <I18nContext.Provider value={{ locale, toggleLocale, setLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}

export function LanguageToggle() {
  const { locale, toggleLocale, t } = useI18n();
  return (
    <button
      type="button"
      className="btn-secondary"
      style={{ height: 34, padding: '0 10px', fontSize: '0.78rem', fontWeight: 700 }}
      onClick={toggleLocale}
      title={t('common.switchLanguage')}
      aria-label={t('common.switchLanguage')}
    >
      {locale.toUpperCase()}
    </button>
  );
}
