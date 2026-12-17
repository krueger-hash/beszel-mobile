import { Text, type TextProps } from 'react-native';

import { font, type Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

const variants = {
  largeTitle: { fontFamily: font.bold, fontSize: 34, letterSpacing: -0.7 },
  title: { fontFamily: font.semibold, fontSize: 22 },
  headline: { fontFamily: font.semibold, fontSize: 17 },
  body: { fontFamily: font.regular, fontSize: 15 },
  caption: { fontFamily: font.regular, fontSize: 13 },
} as const;

export interface AppTextProps extends TextProps {
  variant?: keyof typeof variants;
  color?: keyof Palette;
}

/** All text in the app. Digits are always tabular so live values do not jitter. */
export function AppText({ variant = 'body', color = 'text', style, ...rest }: AppTextProps) {
  const palette = usePalette();
  return (
    <Text
      style={[{ color: palette[color], fontVariant: ['tabular-nums'] }, variants[variant], style]}
      {...rest}
    />
  );
}
