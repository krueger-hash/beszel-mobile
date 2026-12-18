import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { formatBytes, formatClock, formatDate, formatNumber } from '@/components/format';
import { storageHealth, type PoolDataset, type PoolDevice, type StoragePool } from '@/hub';
import { font, radius, space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import {
  BackButton,
  Fact,
  Missing,
  Section,
  Staleness,
  SystemFact,
  styles as parts,
} from './detail-parts';
import { deviceHasErrors, deviceTone, poolHealthWords, poolTone } from './model';
import { toneColor } from './storage-sections';
import { text } from './text';

export interface PoolDetailProps {
  systemId: string;
  poolId: string;
  /** False while another screen covers this one: live updates stop. Default true. */
  active?: boolean;
}

/** One storage pool: health, size and use, scrub, devices with their errors, and datasets. */
export function PoolDetail({ systemId, poolId, active = true }: PoolDetailProps) {
  const storage = storageHealth.useSystemStorage(systemId, { active });
  const pool = storage.pools.find((p) => p.id === poolId);
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const padding = {
    paddingTop: insets.top + space.md,
    paddingBottom: insets.bottom + space.xl,
    paddingHorizontal: space.lg,
  };
  const background = { backgroundColor: palette.background };

  if (!pool) {
    return (
      <View style={[parts.flex, padding, background, parts.gap]}>
        <BackButton systemId={systemId} />
        <Missing
          storage={storage}
          systemId={systemId}
          goneTitle={text.poolGoneTitle}
          goneMessage={text.poolGoneMessage}
        />
      </View>
    );
  }

  const noDetails = pool.devices.length === 0 && pool.datasets.length === 0;
  const header = (
    <View style={parts.gap}>
      <BackButton systemId={systemId} />
      <Staleness storage={storage} />
      <Overview pool={pool} />
      <Facts pool={pool} />
      {pool.statusMessage ? (
        <Section title={text.statusMessage}>
          <AppText selectable>{pool.statusMessage}</AppText>
        </Section>
      ) : null}
      <Scrub pool={pool} />
      {pool.devices.length > 0 ? (
        <Section title={text.devices}>
          {pool.devices.map((device, i) => (
            <DeviceRow key={`${device.name}-${i}`} device={device} first={i === 0} />
          ))}
        </Section>
      ) : null}
      {noDetails ? <AppText color="textMuted">{text.noDetails}</AppText> : null}
      {pool.datasets.length > 0 ? (
        <AppText variant="headline" accessibilityRole="header" style={styles.tableTitle}>
          {text.datasets}
        </AppText>
      ) : null}
    </View>
  );

  const last = pool.datasets.length - 1;
  // Pools can hold hundreds of datasets: they scroll as list items.
  return (
    <FlatList
      style={background}
      data={pool.datasets}
      keyExtractor={(d, i) => `${d.name}-${i}`}
      ListHeaderComponent={header}
      ListHeaderComponentStyle={styles.headerSpace}
      contentContainerStyle={padding}
      initialNumToRender={12}
      windowSize={9}
      renderItem={({ item, index }) => (
        <DatasetRow dataset={item} first={index === 0} last={index === last} />
      )}
    />
  );
}

function Overview({ pool }: { pool: StoragePool }) {
  const tone = poolTone(pool);
  return (
    <View>
      <AppText variant="title" accessibilityRole="header" selectable>
        {pool.name}
      </AppText>
      <AppText color={toneColor[tone]}>{`${text.health}: ${poolHealthWords(pool)}`}</AppText>
    </View>
  );
}

function Facts({ pool }: { pool: StoragePool }) {
  const f = text.facts;
  const raw = (bytes: string) => (pool.raw ? `${bytes} (${text.raw})` : bytes);
  const rows: [string, string | null][] = [
    [f.poolType, text.poolKind[pool.kind]],
    [f.size, pool.sizeBytes === null ? null : raw(formatBytes(pool.sizeBytes))],
    [f.used, pool.usedBytes === null ? null : raw(formatBytes(pool.usedBytes))],
    [f.free, pool.freeBytes === null ? null : formatBytes(pool.freeBytes)],
    [
      f.updated,
      pool.updatedAt === null
        ? null
        : `${formatDate(pool.updatedAt)}, ${formatClock(pool.updatedAt)}`,
    ],
  ];
  return (
    <Section title={text.poolFacts}>
      <SystemFact systemId={pool.systemId} />
      {rows.map(([label, value]) =>
        value ? <Fact key={label} label={label} value={value} /> : null,
      )}
      {pool.raw ? (
        <AppText variant="caption" color="textMuted">
          {text.rawNote}
        </AppText>
      ) : null}
    </Section>
  );
}

function Scrub({ pool }: { pool: StoragePool }) {
  // Btrfs pools report no scrub; ZFS pools always may.
  if (!pool.scrub && pool.kind !== 'zfs') return null;
  const { scrub } = pool;
  return (
    <Section title={text.scrub}>
      {scrub ? (
        <>
          <AppText selectable style={styles.medium}>
            {scrub.state}
          </AppText>
          {scrub.progress ? <AppText selectable>{scrub.progress}</AppText> : null}
          {scrub.errors > 0 ? (
            <AppText color="down">{text.scrubErrors(formatNumber(scrub.errors))}</AppText>
          ) : null}
        </>
      ) : (
        <AppText color="textMuted">{text.scrubNone}</AppText>
      )}
    </Section>
  );
}

function DeviceRow({ device, first }: { device: PoolDevice; first: boolean }) {
  const palette = usePalette();
  const tone = deviceTone(device);
  const errors = deviceHasErrors(device);
  return (
    <View
      accessible
      style={[styles.device, !first && { borderTopColor: palette.hairline, borderTopWidth: 1 }]}>
      <View style={styles.line}>
        <AppText selectable style={[styles.medium, styles.shrink]}>
          {device.name}
        </AppText>
        <AppText color={toneColor[tone]}>{text.poolHealth[device.health]}</AppText>
      </View>
      <AppText variant="caption" color={errors ? 'down' : 'textMuted'}>
        {errors
          ? text.deviceErrors(
              formatNumber(device.readErrors),
              formatNumber(device.writeErrors),
              formatNumber(device.checksumErrors),
            )
          : text.noErrors}
      </AppText>
    </View>
  );
}

function DatasetRow({
  dataset,
  first,
  last,
}: {
  dataset: PoolDataset;
  first: boolean;
  last: boolean;
}) {
  const palette = usePalette();
  const usage =
    dataset.usedBytes === null && dataset.availableBytes === null
      ? null
      : text.datasetUsage(
          dataset.usedBytes === null ? '–' : formatBytes(dataset.usedBytes),
          dataset.availableBytes === null ? '–' : formatBytes(dataset.availableBytes),
        );
  return (
    <View
      accessible
      style={[
        styles.dataset,
        { backgroundColor: palette.card },
        !first && { borderTopColor: palette.hairline, borderTopWidth: 1 },
        first && styles.first,
        last && styles.last,
      ]}>
      <AppText selectable style={styles.medium}>
        {dataset.name}
      </AppText>
      {usage ? (
        <AppText variant="caption" color="textMuted">
          {usage}
        </AppText>
      ) : null}
      {dataset.mountpoint ? (
        <AppText variant="caption" color="textMuted" selectable>
          {dataset.mountpoint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  headerSpace: { marginBottom: space.sm },
  tableTitle: { marginTop: space.sm },
  medium: { fontFamily: font.medium },
  shrink: { flexShrink: 1 },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: space.md,
  },
  device: { paddingVertical: space.sm, gap: 2 },
  dataset: { paddingHorizontal: space.lg, paddingVertical: space.sm, gap: 2 },
  first: { borderTopLeftRadius: radius.card / 2, borderTopRightRadius: radius.card / 2 },
  last: { borderBottomLeftRadius: radius.card / 2, borderBottomRightRadius: radius.card / 2 },
});
