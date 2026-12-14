import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { type StorageAdapter } from '../../storage/profileStorage';

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'pk-calculator:theme-mode:v1';

/** Canopy is designed dark-first (ADR 0011); a stored choice always wins. */
const DEFAULT_THEME_MODE: ThemeMode = 'dark';

interface ThemeContextValue {
  readonly mode: ThemeMode;
  readonly toggleTheme: () => void;
  readonly setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function loadInitialTheme(storage?: StorageAdapter, defaultMode: ThemeMode = DEFAULT_THEME_MODE): ThemeMode {
  const stored = storage?.getItem(THEME_STORAGE_KEY);
  if (stored === 'light' || stored === 'dark') {
    return stored;
  }
  return defaultMode;
}

export interface ThemeProviderProps {
  readonly storage?: StorageAdapter;
  readonly defaultMode?: ThemeMode;
  readonly children: ReactNode;
}

export function ThemeProvider({ storage, defaultMode = DEFAULT_THEME_MODE, children }: ThemeProviderProps) {
  const [mode, setModeState] = useState<ThemeMode>(() => loadInitialTheme(storage, defaultMode));

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', mode);
  }, [mode]);

  const setMode = (nextMode: ThemeMode) => {
    setModeState(nextMode);
    storage?.setItem(THEME_STORAGE_KEY, nextMode);
  };

  const toggleTheme = () => {
    setMode(mode === 'light' ? 'dark' : 'light');
  };

  return (
    <ThemeContext.Provider value={{ mode, toggleTheme, setMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside a ThemeProvider.');
  }
  return ctx;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useOptionalThemeMode(): ThemeMode {
  return useContext(ThemeContext)?.mode ?? 'light';
}
