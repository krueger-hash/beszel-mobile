import { contrast } from './contrast';
import { dark, light, type Palette } from './tokens';

const textColours: (keyof Palette)[] = [
  'text',
  'textMuted',
  'cpu',
  'memory',
  'disk',
  'down',
  'attention',
];

describe.each([
  ['dark', dark],
  ['light', light],
])('%s palette', (_, palette) => {
  it.each(textColours)('%s is readable on a card', (name) => {
    expect(contrast(palette[name], palette.card)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the highlighted value readable', () => {
    expect(contrast(palette.onAttentionFill, palette.attentionFill)).toBeGreaterThanOrEqual(4.5);
  });
});
