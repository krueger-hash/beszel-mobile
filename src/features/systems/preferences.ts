/** Remembers how the systems screen lays out systems. Not a secret, so MMKV is fine. */
import { useState } from 'react';
import { createMMKV } from 'react-native-mmkv';

export type SystemsLayout = 'cards' | 'list';

const storage = createMMKV({ id: 'preferences' });
const LAYOUT_KEY = 'systems.layout';

export function readSystemsLayout(): SystemsLayout {
  return storage.getString(LAYOUT_KEY) === 'list' ? 'list' : 'cards';
}

export function writeSystemsLayout(layout: SystemsLayout): void {
  storage.set(LAYOUT_KEY, layout);
}

export function useSystemsLayout(): [SystemsLayout, (layout: SystemsLayout) => void] {
  const [layout, setLayout] = useState(readSystemsLayout);
  return [
    layout,
    (next) => {
      writeSystemsLayout(next);
      setLayout(next);
    },
  ];
}
