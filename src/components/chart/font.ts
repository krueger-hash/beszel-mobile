import { loadData, Skia, type SkFont, type SkTypeface } from '@shopify/react-native-skia';
import { useEffect, useMemo, useState } from 'react';

const source = require('@expo-google-fonts/rubik/500Medium/Rubik_500Medium.ttf');

let typeface: SkTypeface | null = null;
let loading: Promise<SkTypeface | null> | null = null;

function loadTypeface(): Promise<SkTypeface | null> {
  loading ??= loadData(source, (data) => Skia.Typeface.MakeFreeTypeFaceFromData(data)).then(
    (face) => (typeface = face),
  );
  return loading;
}

/** The scrub readout font. The font file is read once for every chart in the app. */
export function useChartFont(size: number): SkFont | null {
  const [face, setFace] = useState<SkTypeface | null>(typeface);
  useEffect(() => {
    if (face) return;
    let live = true;
    void loadTypeface().then((loaded) => {
      if (live) setFace(loaded);
    });
    return () => {
      live = false;
    };
  }, [face]);
  return useMemo(() => (face ? Skia.Font(face, size) : null), [face, size]);
}
