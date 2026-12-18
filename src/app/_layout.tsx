import {
  Rubik_400Regular,
  Rubik_500Medium,
  Rubik_600SemiBold,
  Rubik_700Bold,
  useFonts,
} from '@expo-google-fonts/rubik';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { StatusBarScrim } from '@/components/status-bar-scrim';
import { hub } from '@/hub';
import { usePalette } from '@/theme/use-palette';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const palette = usePalette();
  const hasHubs = hub.useSavedHubs().length > 0;
  const [loaded, error] = useFonts({
    Rubik_400Regular,
    Rubik_500Medium,
    Rubik_600SemiBold,
    Rubik_700Bold,
  });
  const ready = loaded || error !== null;

  useEffect(() => hub.start(), []);

  if (!ready) return null;
  // Saved hubs and their systems are read synchronously when the hub module loads, so the
  // first screen draws saved data in its first layout; the splash stays up until then.
  return (
    <GestureHandlerRootView style={styles.root} onLayout={() => void SplashScreen.hideAsync()}>
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: palette.background },
        }}>
        <Stack.Protected guard={hasHubs}>
          <Stack.Screen name="(tabs)" />
          {/* Guarded so that a deep link needs a saved hub. */}
          <Stack.Screen name="system/[id]" />
          <Stack.Screen name="container/[id]" />
          <Stack.Screen name="disk/[id]" />
          <Stack.Screen name="storage-pool/[id]" />
          <Stack.Screen name="monitors" />
          <Stack.Screen name="monitor/[id]" />
          <Stack.Screen name="services/[systemId]/index" />
          <Stack.Screen name="services/[systemId]/[name]" />
          <Stack.Screen name="updates/[systemId]" />
          <Stack.Screen name="alerts/edit" />
          <Stack.Screen name="alerts/quiet-hours/index" />
          <Stack.Screen name="alerts/quiet-hours/[id]" />
          {/* Development only. Guarded so that a first run cannot open on it instead of sign-in. */}
          <Stack.Screen name="gallery" />
        </Stack.Protected>
        {/* First run, with no saved hub, lands here: it is the first screen not guarded. */}
        <Stack.Screen name="sign-in" />
      </Stack>
      {/* One strip for every screen, so nothing scrolls under the status bar unreadably. */}
      <StatusBarScrim />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
