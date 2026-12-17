import { createContext, useContext } from 'react';
import { useColorScheme } from 'react-native';

import { dark, light, type Palette } from './tokens';

export type ColorScheme = 'dark' | 'light';

/**
 * Forces a scheme on everything below it. The app follows the phone's setting; only the
 * component gallery uses this, to show both themes without changing the phone.
 */
export const ColorSchemeOverride = createContext<ColorScheme | null>(null);

/** The dark or light setting in effect: an override if there is one, otherwise the phone's. */
export function useScheme(): ColorScheme {
  const override = useContext(ColorSchemeOverride);
  const system = useColorScheme();
  return override ?? (system === 'light' ? 'light' : 'dark');
}

/** The palette for the phone's current dark or light setting. */
export function usePalette(): Palette {
  return useScheme() === 'light' ? light : dark;
}
