import { useColorScheme } from 'react-native';

import { dark, light, type Palette } from './tokens';

/** The palette for the phone's current dark or light setting. */
export function usePalette(): Palette {
  return useColorScheme() === 'light' ? light : dark;
}
