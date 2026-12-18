import { Platform } from 'react-native';

/** Colours from the approved "Rings" design. Every colour in the app comes from here. */
export interface Palette {
  background: string;
  card: string;
  raised: string;
  text: string;
  textMuted: string;
  hairline: string;
  cpu: string;
  memory: string;
  disk: string;
  /** Unfilled part of each ring, a dim shade of the metric's colour. */
  cpuTrack: string;
  memoryTrack: string;
  diskTrack: string;
  /** Rings of a system that has no current values (down, paused, pending). */
  ringTrack: string;
  /** Grid lines and axis rules in charts. */
  chartGrid: string;
  down: string;
  downOutline: string;
  attention: string;
  attentionOutline: string;
  attentionFill: string;
  onAttentionFill: string;
  toggleOn: string;
  bar: string;
  /** Used when the bar cannot blur what is behind it. */
  barNoBlur: string;
  barBorder: string;
  barActive: string;
  barText: string;
  /** Dims the screen behind a sheet or menu. */
  backdrop: string;
}

export const dark: Palette = {
  background: '#000000',
  card: '#17171B',
  raised: '#34343C',
  text: '#FFFFFF',
  textMuted: '#A3A3AD',
  hairline: '#26262C',
  cpu: '#FF5A7A',
  memory: '#B6F24A',
  disk: '#45D6F5',
  cpuTrack: '#4A1C27',
  memoryTrack: '#33431A',
  diskTrack: '#173F4B',
  ringTrack: '#2A2A30',
  chartGrid: '#2A2A31',
  down: '#FF8A80',
  downOutline: '#E5484D',
  attention: '#FFB84D',
  attentionOutline: '#C98A1B',
  attentionFill: '#FFB84D',
  onAttentionFill: '#1A1200',
  toggleOn: '#5E9E12',
  bar: 'rgba(44, 44, 52, 0.66)',
  barNoBlur: 'rgba(36, 36, 42, 0.94)',
  barBorder: 'rgba(255, 255, 255, 0.14)',
  barActive: 'rgba(255, 255, 255, 0.16)',
  barText: '#D6D6DE',
  backdrop: 'rgba(0, 0, 0, 0.6)',
};

export const light: Palette = {
  background: '#F1F1F5',
  card: '#FFFFFF',
  raised: '#E4E4EB',
  text: '#15151A',
  textMuted: '#62626D',
  hairline: '#DEDEE6',
  cpu: '#DB2350',
  memory: '#3D7D00',
  disk: '#007A9C',
  cpuTrack: '#F6CAD5',
  memoryTrack: '#D2E3C2',
  diskTrack: '#BFDDE7',
  ringTrack: '#E2E2E9',
  chartGrid: '#E6E6EC',
  down: '#C4232B',
  downOutline: '#E5484D',
  attention: '#8F5200',
  attentionOutline: '#C98A1B',
  attentionFill: '#FFC86B',
  onAttentionFill: '#1A1200',
  toggleOn: '#5E9E12',
  bar: 'rgba(255, 255, 255, 0.70)',
  barNoBlur: 'rgba(255, 255, 255, 0.96)',
  barBorder: 'rgba(20, 20, 30, 0.10)',
  barActive: 'rgba(20, 20, 40, 0.09)',
  barText: '#4A4A55',
  backdrop: 'rgba(20, 20, 30, 0.4)',
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;

export const radius = { card: 24, control: 22, bar: 33 } as const;

export const font = {
  regular: 'Rubik_400Regular',
  medium: 'Rubik_500Medium',
  semibold: 'Rubik_600SemiBold',
  bold: 'Rubik_700Bold',
  /** The phone's fixed-width font, for logs. */
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
} as const;

/** Smallest touch target, in dp. */
export const touchTarget = 44;

/** The floating bar's height and its gap to the safe area. Screens pad their content by the sum. */
export const floatingBar = { height: 66, inset: 16, gap: 12 } as const;

/**
 * Colours for chart series that are not CPU, memory or disk, such as sensors or containers, in
 * order of use. None resembles a ring colour, which keep their meaning.
 */
export const seriesColors = {
  dark: ['#B18CFF', '#FF9F43', '#5B8CFF', '#F5D547', '#FF7EDB', '#4ADE9A', '#C9A27A', '#9AA4FF'],
  light: ['#6D3FD1', '#B85C00', '#2F5BD3', '#8A6D00', '#B3268F', '#0E8A57', '#7A5A35', '#4B55C9'],
} as const;
