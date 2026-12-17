import { BlurTargetView } from 'expo-blur';
import { TabList, Tabs, TabSlot, TabTrigger } from 'expo-router/ui';
import { type ComponentRef, useRef } from 'react';
import { StyleSheet, type View } from 'react-native';

import { FloatingBar } from '@/components/floating-bar';
import { TabButton } from '@/components/tab-button';

export default function TabsLayout() {
  const content = useRef<ComponentRef<typeof View> | null>(null);
  return (
    <Tabs>
      <BlurTargetView ref={content} style={styles.content}>
        <TabSlot />
      </BlurTargetView>
      <TabList asChild>
        <FloatingBar blurTarget={content}>
          <TabTrigger name="systems" href="/" asChild>
            <TabButton icon="systems" label="Systems" />
          </TabTrigger>
          <TabTrigger name="containers" href="/containers" asChild>
            <TabButton icon="containers" label="Containers" />
          </TabTrigger>
          <TabTrigger name="alerts" href="/alerts" asChild>
            <TabButton icon="alerts" label="Alerts" />
          </TabTrigger>
          <TabTrigger name="settings" href="/settings" asChild>
            <TabButton icon="settings" label="Settings" />
          </TabTrigger>
        </FloatingBar>
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({ content: { flex: 1 } });
