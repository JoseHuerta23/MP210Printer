import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { dark, light } from './colors';

export type { ColorTokens } from './colors';
export { dark, light };

type ThemeOverride = 'system' | 'light' | 'dark';

const ThemeOverrideContext = createContext<ThemeOverride>('system');

export function ThemeProvider({
  children,
  override,
}: {
  children: React.ReactNode;
  override: ThemeOverride;
}) {
  return React.createElement(ThemeOverrideContext.Provider, { value: override }, children);
}

export function useTheme() {
  const override = useContext(ThemeOverrideContext);
  const systemScheme = useColorScheme();

  const isDark = useMemo(() => {
    if (override === 'dark')  return true;
    if (override === 'light') return false;
    return systemScheme === 'dark';
  }, [override, systemScheme]);

  const colors = useMemo(() => (isDark ? dark : light), [isDark]);
  return { colors, isDark };
}
