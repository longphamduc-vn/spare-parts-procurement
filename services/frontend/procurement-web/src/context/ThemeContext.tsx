import React, { createContext, useContext, useEffect, useState } from 'react';

type Theme = 'light' | 'dim' | 'dark';

const THEME_ORDER: Theme[] = ['light', 'dim', 'dark'];

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<Theme>(() => {
    const saved = localStorage.getItem('ops_theme');
    if (saved === 'dark' || saved === 'dim' || saved === 'light') return saved;
    // No choice yet: follow the operating system, so a dark desktop gets a dark app.
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dim', 'dark');
    if (theme === 'dim') {
      // Reuse all dark:* utilities while CSS variables soften the dark slate surfaces.
      root.classList.add('dark', 'dim');
    } else if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.add('light');
    }
  }, [theme]);

  // Only a choice the user makes is stored; until then the system setting decides.
  const setTheme = (t: Theme) => {
    localStorage.setItem('ops_theme', t);
    setThemeState(t);
  };

  const toggleTheme = () => {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length];
    setTheme(next);
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

