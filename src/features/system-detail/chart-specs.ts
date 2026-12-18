/**
 * Which charts a system gets and what each draws, from its history. A chart appears only when
 * the system reports its data, as on the web dashboard. Plain functions, run once per change.
 */
import type { ChartSeries } from '@/components/chart/chart';
import type { Value } from '@/components/chart/series';
import {
  decimalsForStep,
  formatBytes,
  formatBytesOf,
  formatBytesTick,
  formatNumber,
  formatPercent,
  formatPercentTick,
  formatRate,
  formatRateTick,
  formatTemperature,
} from '@/components/format';
import type { ContainerPoint, ContainerUsage, StatsPoint } from '@/hub';
import type { Palette } from '@/theme/tokens';

import { strings } from './strings';

const t = strings.charts;

export interface ChartView {
  kind: 'line' | 'bar';
  times: readonly number[];
  series: readonly ChartSeries[];
  formatValue: (value: number) => string;
  formatTick?: (value: number, step: number) => string;
  yMin?: number;
  yMax?: number;
  yFit?: boolean;
  binary?: boolean;
  stacked?: boolean;
  area?: boolean;
}

export interface ChartSpec {
  key: string;
  title: string;
  titleColor: keyof Palette;
  /** The latest value as text, for the card header. */
  value: string | null;
  height: number;
  /** Ways to show the data, such as CPU in total, by state or by core. The first is the default. */
  views: readonly { key: string; label: string; view: ChartView }[];
}

export interface ChartColors {
  palette: Palette;
  /** Colours for series that are not CPU, memory or disk. */
  series: readonly string[];
}

type Picker<T> = (point: T) => number | null | undefined;

function column<T>(points: readonly T[], pick: Picker<T>): Value[] {
  return points.map((p) => {
    const v = pick(p);
    return v === undefined || v === null || !Number.isFinite(v) ? null : v;
  });
}

function has<T>(points: readonly T[], pick: Picker<T>): boolean {
  return points.some((p) => {
    const v = pick(p);
    return v !== undefined && v !== null && Number.isFinite(v);
  });
}

function latest<T>(points: readonly T[], pick: Picker<T>): number | null {
  for (let i = points.length - 1; i >= 0; i--) {
    const v = pick(points[i]!);
    if (v !== undefined && v !== null && Number.isFinite(v)) return v;
  }
  return null;
}

/** Keys of a per-name record over all points, ordered by their latest value, largest first. */
function namesOf<T>(
  points: readonly T[],
  record: (point: T) => object | null | undefined,
  value: (point: T, name: string) => number | null | undefined,
): string[] {
  const names = new Set<string>();
  for (const p of points) for (const name of Object.keys(record(p) ?? {})) names.add(name);
  const last = (name: string) => latest(points, (p) => value(p, name)) ?? -Infinity;
  return [...names].sort((a, b) => last(b) - last(a) || a.localeCompare(b));
}

const percent = (v: number) => formatPercent(v, { precise: true });
const plain = (v: number) => formatNumber(v, 2);
const plainTick = (v: number, step: number) => formatNumber(v, decimalsForStep(step));
const rpm = (v: number) => t.rpm(formatNumber(v));
const watts = (v: number) => t.watts(formatNumber(v, 1));

const color = (colors: ChartColors, i: number) => colors.series[i % colors.series.length]!;

function single(key: string, view: ChartView) {
  return [{ key, label: '', view }];
}

function cpuChart(stats: readonly StatsPoint[], times: number[], colors: ChartColors): ChartSpec {
  const { palette } = colors;
  const total: ChartView = {
    kind: 'bar',
    times,
    series: [{ label: t.cpu, color: palette.cpu, values: column(stats, (p) => p.cpuPercent) }],
    formatValue: percent,
    formatTick: formatPercentTick,
    yMin: 0,
  };
  const views: { key: string; label: string; view: ChartView }[] = [
    { key: 'total', label: t.cpuViews.total, view: total },
  ];
  if (has(stats, (p) => p.cpuStates?.idle)) {
    const states = ['user', 'system', 'ioWait', 'steal', 'other'] as const;
    views.push({
      key: 'states',
      label: t.cpuViews.states,
      view: {
        kind: 'line',
        times,
        series: states.map((state, i) => ({
          label: t.cpuStates[state],
          color: i === 0 ? palette.cpu : color(colors, i - 1),
          values: column(stats, (p) => p.cpuStates?.[state]),
        })),
        formatValue: percent,
        formatTick: formatPercentTick,
        stacked: true,
        yMin: 0,
      },
    });
  }
  const cores = Math.max(0, ...stats.map((p) => p.cpuCorePercents?.length ?? 0));
  if (cores > 1) {
    views.push({
      key: 'cores',
      label: t.cpuViews.cores,
      view: {
        kind: 'line',
        times,
        series: Array.from({ length: cores }, (_, i) => ({
          label: t.core(i),
          color: color(colors, i),
          values: column(stats, (p) => p.cpuCorePercents?.[i]),
        })),
        formatValue: percent,
        formatTick: formatPercentTick,
        yMin: 0,
        yMax: 100,
      },
    });
  }
  const value = latest(stats, (p) => p.cpuPercent);
  return {
    key: 'cpu',
    title: t.cpu,
    titleColor: 'cpu',
    value: value === null ? null : formatPercent(value),
    height: 140,
    views,
  };
}

function bytesOf(used: number | null, total: number | null): string | null {
  if (used === null) return null;
  return total === null ? formatBytes(used) : formatBytesOf(used, total);
}

function containerCharts(containers: readonly ContainerPoint[], colors: ChartColors): ChartSpec[] {
  if (containers.length === 0) return [];
  const times = containers.map((p) => p.time);
  const charts: ChartSpec[] = [];
  const make = (
    key: string,
    title: string,
    pick: (usage: ContainerUsage) => number | null,
    format: (v: number) => string,
    formatTick: (v: number, step: number) => string,
    binary: boolean,
  ) => {
    const value = (p: ContainerPoint, name: string) => {
      const usage = p.containers[name];
      return usage ? pick(usage) : null;
    };
    const names = namesOf(containers, (p) => p.containers, value);
    if (!names.some((name) => has(containers, (p) => value(p, name)))) return;
    const totals = latestTotal(containers, names, value);
    charts.push({
      key,
      title,
      titleColor: 'text',
      value: totals === null ? null : format(totals),
      height: 160,
      views: single(key, {
        kind: 'line',
        times,
        series: names.map((name, i) => ({
          label: name,
          color: color(colors, i),
          values: column(containers, (p) => value(p, name)),
        })),
        formatValue: format,
        formatTick,
        binary,
        stacked: true,
      }),
    });
  };
  make('containerCpu', t.containerCpu, (u) => u.cpuPercent, percent, formatPercentTick, false);
  make(
    'containerMemory',
    t.containerMemory,
    (u) => u.memoryBytes,
    formatBytes,
    formatBytesTick,
    true,
  );
  make(
    'containerNetwork',
    t.containerNetwork,
    (u) =>
      u.sentBytesPerSecond === null && u.receivedBytesPerSecond === null
        ? null
        : (u.sentBytesPerSecond ?? 0) + (u.receivedBytesPerSecond ?? 0),
    (v) => formatRate(v),
    formatRateTick,
    true,
  );
  return charts;
}

function latestTotal(
  points: readonly ContainerPoint[],
  names: readonly string[],
  value: (p: ContainerPoint, name: string) => number | null,
): number | null {
  const last = points.at(-1);
  if (!last) return null;
  let sum: number | null = null;
  for (const name of names) {
    const v = value(last, name);
    if (v !== null) sum = (sum ?? 0) + v;
  }
  return sum;
}

/** Every chart the system has data for, in the order of the web dashboard. */
export function buildCharts(
  stats: readonly StatsPoint[],
  containers: readonly ContainerPoint[],
  colors: ChartColors,
): ChartSpec[] {
  const { palette } = colors;
  const times = stats.map((p) => p.time);
  const charts: ChartSpec[] = [];
  const containerSpecs = containerCharts(containers, colors);
  const containerChart = (key: string) => {
    const spec = containerSpecs.find((c) => c.key === key);
    if (spec) charts.push(spec);
  };

  if (has(stats, (p) => p.cpuPercent)) charts.push(cpuChart(stats, times, colors));
  containerChart('containerCpu');

  if (has(stats, (p) => p.memory?.usedBytes)) {
    const total = latest(stats, (p) => p.memory?.totalBytes);
    const series: ChartSeries[] = [
      {
        label: t.memoryUsed,
        color: palette.memory,
        values: column(stats, (p) => p.memory?.usedBytes),
      },
    ];
    if (stats.some((p) => (p.memory?.zfsArcBytes ?? 0) > 0)) {
      series.push({
        label: t.zfsArc,
        color: color(colors, 5),
        values: column(stats, (p) => p.memory?.zfsArcBytes),
      });
    }
    if (stats.some((p) => (p.memory?.cacheBytes ?? 0) > 0)) {
      series.push({
        label: t.memoryCache,
        color: color(colors, 2),
        values: column(stats, (p) => p.memory?.cacheBytes),
      });
    }
    charts.push({
      key: 'memory',
      title: t.memory,
      titleColor: 'memory',
      value: bytesOf(
        latest(stats, (p) => p.memory?.usedBytes),
        total,
      ),
      height: 140,
      views: single('memory', {
        kind: 'line',
        times,
        series,
        formatValue: formatBytes,
        formatTick: formatBytesTick,
        binary: true,
        stacked: series.length > 1,
        area: true,
        yMin: 0,
        yMax: total ?? undefined,
      }),
    });
  }
  containerChart('containerMemory');

  if (has(stats, (p) => p.disk?.usedBytes)) {
    const total = latest(stats, (p) => p.disk?.totalBytes);
    charts.push({
      key: 'disk',
      title: t.disk,
      titleColor: 'disk',
      value: bytesOf(
        latest(stats, (p) => p.disk?.usedBytes),
        total,
      ),
      height: 140,
      views: single('disk', {
        kind: 'line',
        times,
        series: [
          {
            label: t.diskUsed,
            color: palette.disk,
            values: column(stats, (p) => p.disk?.usedBytes),
          },
        ],
        formatValue: formatBytes,
        formatTick: formatBytesTick,
        binary: true,
        area: true,
        yMin: 0,
        yMax: total ?? undefined,
      }),
    });
  }

  if (has(stats, (p) => p.diskIo?.readBytesPerSecond)) {
    charts.push(
      ioChart(
        'diskIo',
        t.diskIo,
        stats,
        times,
        colors,
        (p) => p.diskIo?.readBytesPerSecond,
        (p) => p.diskIo?.writeBytesPerSecond,
      ),
    );
  }

  if (has(stats, (p) => p.network?.sentBytesPerSecond)) {
    const sent = (p: StatsPoint) => p.network?.sentBytesPerSecond;
    const received = (p: StatsPoint) => p.network?.receivedBytesPerSecond;
    const last = stats.at(-1)?.network;
    charts.push({
      key: 'network',
      title: t.network,
      titleColor: 'text',
      value: last ? formatRate(last.sentBytesPerSecond + last.receivedBytesPerSecond) : null,
      height: 160,
      views: single('network', {
        kind: 'line',
        times,
        series: [
          { label: t.received, color: color(colors, 2), values: column(stats, received) },
          { label: t.sent, color: color(colors, 1), values: column(stats, sent) },
        ],
        formatValue: (v) => formatRate(v),
        formatTick: formatRateTick,
        binary: true,
        area: true,
      }),
    });
  }
  containerChart('containerNetwork');

  if (stats.some((p) => (p.swap?.usedBytes ?? 0) > 0)) {
    const total = latest(stats, (p) => p.swap?.totalBytes);
    charts.push({
      key: 'swap',
      title: t.swap,
      titleColor: 'text',
      value: bytesOf(
        latest(stats, (p) => p.swap?.usedBytes),
        total,
      ),
      height: 120,
      views: single('swap', {
        kind: 'line',
        times,
        series: [
          {
            label: t.swapUsed,
            color: color(colors, 0),
            values: column(stats, (p) => p.swap?.usedBytes),
          },
        ],
        formatValue: formatBytes,
        formatTick: formatBytesTick,
        binary: true,
        area: true,
        yMin: 0,
        yMax: total ?? undefined,
      }),
    });
  }

  if (has(stats, (p) => p.loadAverage?.[0])) {
    const loads = [t.load1, t.load5, t.load15];
    const value = latest(stats, (p) => p.loadAverage?.[0]);
    charts.push({
      key: 'load',
      title: t.load,
      titleColor: 'text',
      value: value === null ? null : plain(value),
      height: 140,
      views: single('load', {
        kind: 'line',
        times,
        series: loads.map((label, i) => ({
          label,
          color: color(colors, i),
          values: column(stats, (p) => p.loadAverage?.[i]),
        })),
        formatValue: plain,
        formatTick: plainTick,
      }),
    });
  }

  const sensors = (
    key: 'temperatures' | 'fans',
    title: string,
    record: (p: StatsPoint) => Readonly<Record<string, number>> | null,
    format: (v: number) => string,
  ) => {
    const names = namesOf(stats, record, (p, name) => record(p)?.[name]);
    if (names.length === 0) return;
    const values = names.map((name) => latest(stats, (p) => record(p)?.[name]) ?? -Infinity);
    const highest = Math.max(...values);
    charts.push({
      key,
      title,
      titleColor: 'text',
      value: Number.isFinite(highest) ? format(highest) : null,
      height: 160,
      views: single(key, {
        kind: 'line',
        times,
        series: names.map((name, i) => ({
          label: name,
          color: color(colors, i),
          values: column(stats, (p) => record(p)?.[name]),
        })),
        formatValue: format,
        yFit: true,
      }),
    });
  };
  sensors(
    'temperatures',
    t.temperatures,
    (p) => p.temperatures,
    (v) => formatTemperature(v),
  );
  sensors('fans', t.fans, (p) => p.fanRpms, rpm);

  const batteries = namesOf(
    stats,
    (p) => p.batteryPercents,
    (p, name) => p.batteryPercents?.[name],
  );
  if (batteries.length > 0 || has(stats, (p) => p.batteryPercent)) {
    const series: ChartSeries[] =
      batteries.length > 0
        ? batteries.map((name, i) => ({
            label: name,
            color: color(colors, i),
            values: column(stats, (p) => p.batteryPercents?.[name]),
          }))
        : [
            {
              label: t.charge,
              color: color(colors, 5),
              values: column(stats, (p) => p.batteryPercent),
            },
          ];
    const value = latest(
      stats,
      (p) => p.batteryPercent ?? (batteries[0] ? p.batteryPercents?.[batteries[0]] : null),
    );
    charts.push({
      key: 'battery',
      title: t.battery,
      titleColor: 'text',
      value: value === null ? null : formatPercent(value),
      height: 120,
      views: single('battery', {
        kind: 'line',
        times,
        series,
        formatValue: (v) => formatPercent(v),
        formatTick: formatPercentTick,
        area: batteries.length === 0,
        yMin: 0,
        yMax: 100,
      }),
    });
  }

  const gpuIds = namesOf(
    stats,
    (p) => p.gpus,
    (p, id) => p.gpus?.[id]?.usagePercent,
  );
  for (const [i, id] of gpuIds.entries()) {
    const name = [...stats].reverse().find((p) => p.gpus?.[id])?.gpus?.[id]?.name ?? id;
    const usage = (p: StatsPoint) => p.gpus?.[id]?.usagePercent;
    if (has(stats, usage)) {
      const value = latest(stats, usage);
      charts.push({
        key: `gpu:${id}`,
        title: t.gpu(name),
        titleColor: 'text',
        value: value === null ? null : formatPercent(value),
        height: 140,
        views: single('gpu', {
          kind: 'line',
          times,
          series: [{ label: t.usage, color: color(colors, i), values: column(stats, usage) }],
          formatValue: percent,
          formatTick: formatPercentTick,
          area: true,
          yMin: 0,
          yMax: 100,
        }),
      });
    }
    const used = (p: StatsPoint) => p.gpus?.[id]?.memoryUsedBytes;
    if (has(stats, used)) {
      const total = latest(stats, (p) => p.gpus?.[id]?.memoryTotalBytes);
      charts.push({
        key: `gpuMemory:${id}`,
        title: t.gpuMemory(name),
        titleColor: 'text',
        value: bytesOf(latest(stats, used), total),
        height: 140,
        views: single('gpuMemory', {
          kind: 'line',
          times,
          series: [{ label: t.usage, color: color(colors, i + 1), values: column(stats, used) }],
          formatValue: formatBytes,
          formatTick: formatBytesTick,
          binary: true,
          area: true,
          yMin: 0,
          yMax: total ?? undefined,
        }),
      });
    }
  }
  const powered = gpuIds.filter((id) => has(stats, (p) => p.gpus?.[id]?.powerWatts));
  if (powered.length > 0) {
    const value = powered.reduce(
      (sum, id) => sum + (latest(stats, (p) => p.gpus?.[id]?.powerWatts) ?? 0),
      0,
    );
    charts.push({
      key: 'gpuPower',
      title: t.gpuPower,
      titleColor: 'text',
      value: watts(value),
      height: 140,
      views: single('gpuPower', {
        kind: 'line',
        times,
        series: powered.map((id, i) => ({
          label: stats.at(-1)?.gpus?.[id]?.name ?? id,
          color: color(colors, i),
          values: column(stats, (p) => p.gpus?.[id]?.powerWatts),
        })),
        formatValue: watts,
        formatTick: plainTick,
      }),
    });
  }

  const disks = namesOf(
    stats,
    (p) => p.extraDisks,
    (p, name) => p.extraDisks?.[name]?.usedBytes,
  ).sort((a, b) => a.localeCompare(b));
  for (const name of disks) {
    const used = (p: StatsPoint) => p.extraDisks?.[name]?.usedBytes;
    if (has(stats, used)) {
      const total = latest(stats, (p) => p.extraDisks?.[name]?.totalBytes);
      charts.push({
        key: `extraDisk:${name}`,
        title: t.extraDisk(name),
        titleColor: 'disk',
        value: bytesOf(latest(stats, used), total),
        height: 120,
        views: single('extraDisk', {
          kind: 'line',
          times,
          series: [{ label: t.diskUsed, color: palette.disk, values: column(stats, used) }],
          formatValue: formatBytes,
          formatTick: formatBytesTick,
          binary: true,
          area: true,
          yMin: 0,
          yMax: total ?? undefined,
        }),
      });
    }
    const read = (p: StatsPoint) => p.extraDisks?.[name]?.readBytesPerSecond;
    const write = (p: StatsPoint) => p.extraDisks?.[name]?.writeBytesPerSecond;
    if (has(stats, read) || has(stats, write)) {
      charts.push(
        ioChart(`extraDiskIo:${name}`, t.extraDiskIo(name), stats, times, colors, read, write),
      );
    }
  }

  return charts;
}

function ioChart(
  key: string,
  title: string,
  stats: readonly StatsPoint[],
  times: number[],
  colors: ChartColors,
  read: Picker<StatsPoint>,
  write: Picker<StatsPoint>,
): ChartSpec {
  const r = latest(stats, read);
  const w = latest(stats, write);
  return {
    key,
    title,
    titleColor: 'text',
    value: r === null && w === null ? null : formatRate((r ?? 0) + (w ?? 0)),
    height: 140,
    views: single(key, {
      kind: 'line',
      times,
      series: [
        { label: t.read, color: color(colors, 2), values: column(stats, read) },
        { label: t.write, color: color(colors, 1), values: column(stats, write) },
      ],
      formatValue: (v) => formatRate(v),
      formatTick: formatRateTick,
      binary: true,
      area: true,
    }),
  };
}

function sameNumbers(a: readonly Value[], b: readonly Value[]): boolean {
  return a === b || (a.length === b.length && a.every((v, i) => v === b[i]));
}

function sameSeries(a: ChartSeries, b: ChartSeries): boolean {
  return a.label === b.label && a.color === b.color && sameNumbers(a.values, b.values);
}

/**
 * Keeps the previous objects for what did not change: a series with the same values, and a
 * whole chart when all of it is the same. Memoised cards then skip charts whose data stayed,
 * as most do on the 1 minute range when one metric moves.
 */
export function reuseUnchanged(
  previous: readonly ChartSpec[],
  next: readonly ChartSpec[],
): ChartSpec[] {
  const byKey = new Map(previous.map((spec) => [spec.key, spec]));
  return next.map((spec) => {
    const old = byKey.get(spec.key);
    if (!old || old.views.length !== spec.views.length) return spec;
    let same = old.title === spec.title && old.value === spec.value && old.height === spec.height;
    const views = spec.views.map((entry, i) => {
      const before = old.views[i]!;
      const series = entry.view.series.map((s, j) => {
        const prior = before.view.series[j];
        return prior && sameSeries(prior, s) ? prior : s;
      });
      const times = sameNumbers(before.view.times, entry.view.times)
        ? before.view.times
        : entry.view.times;
      const unchanged =
        before.key === entry.key &&
        times === before.view.times &&
        series.length === before.view.series.length &&
        series.every((s, j) => s === before.view.series[j]);
      if (!unchanged) same = false;
      return unchanged ? before : { ...entry, view: { ...entry.view, times, series } };
    });
    return same ? old : { ...spec, views };
  });
}
