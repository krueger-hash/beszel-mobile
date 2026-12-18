import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { LineChart } from '@/components/chart/chart';
import { ChartScrubGroup } from '@/components/chart/scrub';
import { ErrorState } from '@/components/error-state';
import {
  formatBytes,
  formatBytesTick,
  formatPercent,
  formatPercentTick,
  formatRate,
  formatRateTick,
  formatRelativeTime,
} from '@/components/format';
import { MetricCard } from '@/components/metric-card';
import { ChartSkeleton } from '@/components/skeleton';
import { TimeRangePicker } from '@/components/time-range-picker';
import { containers, type Container, type ContainerHistoryRange } from '@/hub';
import { space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { formatValues } from './container-row';
import { text } from './text';
import { useDetail } from './use-detail';

const ranges: ContainerHistoryRange[] = ['1h', '12h', '24h', '1w', '30d'];

/** CPU, memory and network of one container over a time range, scrubbing together. */
export function ContainerCharts({ container }: { container: Container }) {
  const palette = usePalette();
  const [range, setRange] = useState<ContainerHistoryRange>('1h');
  const { id, systemId, name } = container;
  // The last hour gains a record each minute: load again when the container reports.
  const tick = range === '1h' ? String(container.updatedAt ?? '') : '';
  const history = useDetail(
    `${id}|${range}`,
    async () => {
      const result = await containers.loadHistory({ id, systemId, name }, range);
      return result.ok ? { ok: true as const, data: { range, ...result.data } } : result;
    },
    tick,
  );
  const values = formatValues(container);

  return (
    <View style={styles.box}>
      <TimeRangePicker
        value={range}
        onChange={(next) => {
          if (next !== '1m') setRange(next);
        }}
        ranges={ranges}
      />
      {history.phase === 'loading' ? (
        <>
          <ChartSkeleton height={120} />
          <ChartSkeleton height={120} />
          <ChartSkeleton height={120} />
        </>
      ) : history.phase === 'failed' ? (
        <ErrorState
          title={text.chartsUnavailable}
          message={text.detailProblem(history.problem).message}
          onRetry={history.reload}
        />
      ) : (
        <>
          {history.failed ? (
            <View style={styles.stale} accessibilityRole="alert">
              <AppText variant="caption" color="attention" style={styles.flex}>
                {text.chartsStale(formatRelativeTime(history.data.loadedAt))}
              </AppText>
              <Button label={text.tryAgain} onPress={history.reload} />
            </View>
          ) : null}
          <ChartScrubGroup end={history.data.loadedAt}>
            <MetricCard title={text.metric.cpu} titleColor="cpu" value={values.cpu}>
              <LineChart
                title={text.metric.cpu}
                range={history.data.range}
                times={history.data.times}
                series={[
                  { label: text.metric.cpu, color: palette.cpu, values: history.data.cpuPercent },
                ]}
                formatValue={(v) => formatPercent(v, { precise: true })}
                formatTick={formatPercentTick}
                emptyText={text.noChartData}
                area
                height={130}
              />
            </MetricCard>
            <MetricCard title={text.metric.memory} titleColor="memory" value={values.memory}>
              <LineChart
                title={text.metric.memory}
                range={history.data.range}
                times={history.data.times}
                series={[
                  {
                    label: text.metric.memory,
                    color: palette.memory,
                    values: history.data.memoryBytes,
                  },
                ]}
                formatValue={(v) => formatBytes(v)}
                formatTick={formatBytesTick}
                emptyText={text.noChartData}
                binary
                area
                height={130}
              />
            </MetricCard>
            <MetricCard title={text.metric.network} titleColor="disk" value={values.network}>
              <LineChart
                title={text.metric.network}
                range={history.data.range}
                times={history.data.times}
                series={[
                  {
                    label: text.received,
                    color: palette.disk,
                    values: history.data.receivedBytesPerSecond,
                  },
                  { label: text.sent, color: palette.cpu, values: history.data.sentBytesPerSecond },
                ]}
                formatValue={(v) => formatRate(v)}
                formatTick={formatRateTick}
                emptyText={text.noChartData}
                binary
                area
                height={130}
              />
            </MetricCard>
          </ChartScrubGroup>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.md },
  flex: { flex: 1 },
  stale: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
});
