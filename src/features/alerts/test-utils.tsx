/** Helpers for the alerts feature's screen tests. */
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

export function withSafeArea(element: ReactElement) {
  return <SafeAreaProvider initialMetrics={metrics}>{element}</SafeAreaProvider>;
}
