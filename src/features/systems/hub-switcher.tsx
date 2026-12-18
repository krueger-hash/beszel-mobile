import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { hub } from '@/hub';
import { font, radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { text } from './text';

/** The active hub's name above the title; tapping it lists the saved hubs to switch to. */
export function HubSwitcher({ onAddHub }: { onAddHub: () => void }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const hubs = hub.useSavedHubs();
  const active = hub.useActiveHub();
  const [open, setOpen] = useState(false);
  if (!active) return null;
  const close = () => setOpen(false);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={text.hubSwitcherLabel(active.label)}
        accessibilityHint={text.hubSwitcherHint}
        style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}>
        <AppText color="textMuted" style={styles.triggerText}>
          {active.label}
        </AppText>
        <Icon name="chevronDown" color={palette.textMuted} size={18} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.overlay} accessibilityViewIsModal>
          {/* Behind the sheet, not around it, so screen readers reach every row. */}
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: palette.backdrop }]}
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={text.hubMenuClose}
          />
          <View
            style={[
              styles.sheet,
              { backgroundColor: palette.card, marginTop: insets.top + space.xl },
            ]}>
            <ScrollView contentContainerStyle={styles.list}>
              <AppText variant="headline" accessibilityRole="header" style={styles.heading}>
                {text.hubMenuTitle}
              </AppText>
              {hubs.map((h) => {
                const selected = h.id === active.id;
                return (
                  <Pressable
                    key={h.id}
                    onPress={() => {
                      hub.switchHub(h.id);
                      close();
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={
                      h.signInRequired ? `${h.label}, ${text.signInExpiredShort}` : h.label
                    }
                    style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
                    <View style={styles.itemText}>
                      <AppText style={selected ? styles.selected : undefined}>{h.label}</AppText>
                      {h.signInRequired ? (
                        <AppText variant="caption" color="attention">
                          {text.signInExpiredShort}
                        </AppText>
                      ) : null}
                    </View>
                    {selected ? <Icon name="check" color={palette.text} size={20} /> : null}
                  </Pressable>
                );
              })}
              <Pressable
                onPress={() => {
                  close();
                  onAddHub();
                }}
                accessibilityRole="button"
                style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
                <AppText style={styles.selected}>{text.addHub}</AppText>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    minHeight: touchTarget,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingRight: space.sm,
  },
  triggerText: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
  overlay: { flex: 1, paddingHorizontal: space.lg },
  sheet: { borderRadius: radius.card, maxHeight: '70%', overflow: 'hidden' },
  list: { padding: space.sm },
  heading: { paddingHorizontal: space.md, paddingVertical: space.sm },
  item: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.control - 8,
  },
  itemText: { flex: 1 },
  selected: { fontFamily: font.semibold },
});
