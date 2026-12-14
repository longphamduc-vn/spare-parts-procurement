import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { Language } from '../i18n/translations';
import { translate, type Translate } from '../i18n/translate';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  t: Translate;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // English unless the user picked Vietnamese before.
  const [language, setLanguageState] = useState<Language>(() => {
    const saved = localStorage.getItem('app_language');
    return saved === 'vi' || saved === 'en' ? saved : 'en';
  });

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    try {
      localStorage.setItem('app_language', lang);
    } catch {
      // Ignore localStorage failure in restricted contexts
    }
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguageState((prev) => {
      const next = prev === 'en' ? 'vi' : 'en';
      try {
        localStorage.setItem('app_language', next);
      } catch {
        // Ignore localStorage failure in restricted contexts
      }
      return next;
    });
  }, []);

  const t = useCallback<Translate>(
    (path, defaultTextOrParams, params) => translate(language, path, defaultTextOrParams, params),
    [language],
  );

  const contextValue = useMemo(
    () => ({ language, setLanguage, toggleLanguage, t }),
    [language, setLanguage, toggleLanguage, t],
  );

  return (
    <LanguageContext.Provider value={contextValue}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
