import { Redirect } from 'expo-router';
import type { ComponentType } from 'react';

/*
 * Development only: open beszelmobile://gallery. The require sits behind __DEV__ so that release
 * builds, where Metro folds __DEV__ to false and drops the dead branch, do not bundle the gallery
 * at all; the route then only redirects home.
 */
const Gallery: ComponentType | null = __DEV__
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would always bundle it
    (require('@/components/gallery/gallery') as typeof import('@/components/gallery/gallery'))
      .Gallery
  : null;

export default function GalleryRoute() {
  if (!Gallery) return <Redirect href="/" />;
  return <Gallery />;
}
