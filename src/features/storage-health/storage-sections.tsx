import { router } from 'expo-router';
import { memo, useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import type { CardTone } from '@/components/card';
import { Icon } from '@/components/icon';
import { storageHealth, type Disk, type StoragePool } from '@/hub';
import { radius, space, touchTarget, type Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import {
  diskStatusWords,
  diskSummary,
  diskTone,
  orderDisks,
  orderPools,
  poolHealthWords,
  poolSummary,
  poolTone,
} from './model';
import { text } from './text';

export interface StorageSectionsProps {
  systemId: string;
  /** False while another screen covers this one: live updates stop. Default true. */
  active?: boolean;
}

/**
 * The storage pools and disks of a system, trouble first. Each section takes no space on a
 * system without that data, and nothing shows until there is some. Renders again only when
 * its own data changes, not on every report of the system; rows only when their item does.
 */
export const StorageSections = memo(function StorageSections({
  systemId,
  active = true,
}: StorageSectionsProps) {
  const storage = storageHealth.useSystemStorage(systemId, { active });
  const pools = useMemo(() => orderPools(storage.pools), [storage.pools]);
  const disks = useMemo(() => orderDisks(storage.disks), [storage.disks]);
  const openPool = useCallback(
    (id: string) =>
      router.push({ pathname: '/storage-pool/[id]', params: { id, system: systemId } }),
    [systemId],
  );
  const openDisk = useCallback(
    (id: string) => router.push({ pathname: '/disk/[id]', params: { id, system: systemId } }),
    [systemId],
  );
  if (pools.length === 0 && disks.length === 0) return null;
  return (
    <View style={styles.sections}>
      {pools.length > 0 ? (
        <Section title={text.pools}>
          {pools.map((pool) => (
            <PoolRow key={pool.id} pool={pool} onOpen={openPool} />
          ))}
        </Section>
      ) : null}
      {disks.length > 0 ? (
        <Section title={text.disks}>
          {disks.map((disk) => (
            <DiskRow key={disk.id} disk={disk} onOpen={openDisk} />
          ))}
        </Section>
      ) : null}
    </View>
  );
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText variant="headline" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

const DiskRow = memo(function DiskRow({
  disk,
  onOpen,
}: {
  disk: Disk;
  onOpen: (id: string) => void;
}) {
  const status = diskStatusWords(disk);
  const summary = diskSummary(disk);
  return (
    <Row
      title={disk.name}
      status={status}
      summary={summary}
      tone={diskTone(disk)}
      label={text.spokenDisk(disk.name, status, summary)}
      hint={text.openDiskHint}
      onPress={() => onOpen(disk.id)}
    />
  );
});

const PoolRow = memo(function PoolRow({
  pool,
  onOpen,
}: {
  pool: StoragePool;
  onOpen: (id: string) => void;
}) {
  const health = poolHealthWords(pool);
  const summary = poolSummary(pool);
  return (
    <Row
      title={pool.name}
      status={health}
      summary={summary}
      tone={poolTone(pool)}
      label={text.spokenPool(pool.name, health, summary)}
      hint={text.openPoolHint}
      onPress={() => onOpen(pool.id)}
    />
  );
});

export const toneColor: Record<CardTone, keyof Palette> = {
  down: 'down',
  attention: 'attention',
  normal: 'textMuted',
};

function Row({
  title,
  status,
  summary,
  tone,
  label,
  hint,
  onPress,
}: {
  title: string;
  status: string;
  summary: string;
  tone: CardTone;
  label: string;
  hint: string;
  onPress: () => void;
}) {
  const palette = usePalette();
  const outline =
    tone === 'down'
      ? palette.downOutline
      : tone === 'attention'
        ? palette.attentionOutline
        : 'transparent';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: palette.card, borderColor: outline },
        pressed && styles.pressed,
      ]}>
      <View style={styles.main}>
        <AppText variant="headline" numberOfLines={1}>
          {title}
        </AppText>
        <AppText variant="caption" color={toneColor[tone]}>
          {status}
        </AppText>
        {summary ? (
          <AppText variant="caption" color="textMuted" numberOfLines={2}>
            {summary}
          </AppText>
        ) : null}
      </View>
      <Icon name="chevronRight" color={palette.textMuted} size={18} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sections: { gap: space.lg },
  section: { gap: space.sm },
  row: {
    minHeight: touchTarget + space.lg,
    borderRadius: radius.card - 4,
    borderWidth: 1.5,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  main: { flex: 1, gap: 2 },
  pressed: { opacity: 0.75 },
});
