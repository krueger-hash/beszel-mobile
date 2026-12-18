import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import {
  formatBytes,
  formatDate,
  formatClock,
  formatNumber,
  formatTemperature,
} from '@/components/format';
import { storageHealth, type Disk, type DiskAttribute } from '@/hub';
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
import {
  attributeValue,
  diskStatusWords,
  diskTone,
  failingAttributes,
  powerOnWords,
} from './model';
import { toneColor } from './storage-sections';
import { text } from './text';

export interface DiskDetailProps {
  systemId: string;
  diskId: string;
  /** False while another screen covers this one: live updates stop. Default true. */
  active?: boolean;
}

/** One disk: its S.M.A.R.T. verdict, facts and every attribute it reports. */
export function DiskDetail({ systemId, diskId, active = true }: DiskDetailProps) {
  const storage = storageHealth.useSystemStorage(systemId, { active });
  const disk = storage.disks.find((d) => d.id === diskId);
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const padding = {
    paddingTop: insets.top + space.md,
    paddingBottom: insets.bottom + space.xl,
    paddingHorizontal: space.lg,
  };
  const background = { backgroundColor: palette.background };

  if (!disk) {
    return (
      <View style={[parts.flex, padding, background, parts.gap]}>
        <BackButton systemId={systemId} />
        <Missing
          storage={storage}
          systemId={systemId}
          goneTitle={text.diskGoneTitle}
          goneMessage={text.diskGoneMessage}
        />
      </View>
    );
  }

  const header = (
    <View style={parts.gap}>
      <BackButton systemId={systemId} />
      <Staleness storage={storage} />
      <Overview disk={disk} />
      <Facts disk={disk} />
      <AppText variant="headline" accessibilityRole="header" style={styles.tableTitle}>
        {text.attributes}
      </AppText>
      {disk.attributes.length === 0 ? (
        <AppText color="textMuted">{text.noAttributes}</AppText>
      ) : null}
    </View>
  );

  const last = disk.attributes.length - 1;
  return (
    <FlatList
      style={background}
      data={disk.attributes}
      keyExtractor={(a, i) => `${a.id ?? ''}-${a.name}-${i}`}
      ListHeaderComponent={header}
      ListHeaderComponentStyle={styles.headerSpace}
      contentContainerStyle={padding}
      renderItem={({ item, index }) => (
        <AttributeRow attribute={item} first={index === 0} last={index === last} />
      )}
    />
  );
}

function Overview({ disk }: { disk: Disk }) {
  const tone = diskTone(disk);
  const failing = failingAttributes(disk);
  return (
    <View>
      <AppText variant="title" accessibilityRole="header" selectable>
        {disk.name}
      </AppText>
      <AppText color={toneColor[tone]}>{`${text.selfTest}: ${diskStatusWords(disk)}`}</AppText>
      {failing.length > 0 ? (
        <AppText color="down">
          {text.failingAttributes(failing.map((a) => a.name).join(', '))}
        </AppText>
      ) : null}
    </View>
  );
}

function Facts({ disk }: { disk: Disk }) {
  const f = text.facts;
  const rows: [string, string | null][] = [
    [f.model, disk.model],
    [f.serial, disk.serial],
    [f.firmware, disk.firmware],
    [f.capacity, disk.capacityBytes === null ? null : formatBytes(disk.capacityBytes)],
    [
      f.temperature,
      disk.temperatureCelsius === null ? null : formatTemperature(disk.temperatureCelsius),
    ],
    [f.powerOn, disk.powerOnHours === null ? null : powerOnWords(disk.powerOnHours)],
    [f.powerCycles, disk.powerCycles === null ? null : formatNumber(disk.powerCycles)],
    [f.type, disk.type?.toUpperCase() ?? null],
    [
      f.updated,
      disk.updatedAt === null
        ? null
        : `${formatDate(disk.updatedAt)}, ${formatClock(disk.updatedAt)}`,
    ],
  ];
  return (
    <Section title={text.diskFacts}>
      <SystemFact systemId={disk.systemId} />
      {rows.map(([label, value]) =>
        value ? <Fact key={label} label={label} value={value} /> : null,
      )}
    </Section>
  );
}

function AttributeRow({
  attribute,
  first,
  last,
}: {
  attribute: DiskAttribute;
  first: boolean;
  last: boolean;
}) {
  const palette = usePalette();
  const a = text.attribute;
  const failing = attribute.whenFailed !== null;
  const scores = [
    attribute.normalized === null ? null : `${a.normalized} ${attribute.normalized}`,
    attribute.worst === null ? null : `${a.worst} ${attribute.worst}`,
    attribute.threshold === null ? null : `${a.threshold} ${attribute.threshold}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const value = attributeValue(attribute);
  const color = failing ? 'down' : 'text';
  return (
    <View
      accessible
      style={[
        styles.attribute,
        { backgroundColor: palette.card },
        !first && { borderTopColor: palette.hairline, borderTopWidth: 1 },
        first && styles.first,
        last && styles.last,
      ]}>
      <View style={styles.attributeLine}>
        <AppText color={color} style={styles.attributeName}>
          {attribute.name}
        </AppText>
        <AppText color={color} selectable style={styles.attributeValue}>
          {value}
        </AppText>
      </View>
      {attribute.id !== null || scores ? (
        <AppText variant="caption" color="textMuted">
          {[attribute.id === null ? null : a.id(attribute.id), scores || null]
            .filter(Boolean)
            .join(' · ')}
        </AppText>
      ) : null}
      {failing ? (
        <AppText variant="caption" color="down">
          {a.failing(attribute.whenFailed!)}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  headerSpace: { marginBottom: space.sm },
  tableTitle: { marginTop: space.sm },
  attribute: { paddingHorizontal: space.lg, paddingVertical: space.sm, gap: 2 },
  attributeLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: space.md,
  },
  attributeName: { flexShrink: 1, fontFamily: font.medium },
  attributeValue: { flexShrink: 1, textAlign: 'right' },
  first: { borderTopLeftRadius: radius.card / 2, borderTopRightRadius: radius.card / 2 },
  last: { borderBottomLeftRadius: radius.card / 2, borderBottomRightRadius: radius.card / 2 },
});
