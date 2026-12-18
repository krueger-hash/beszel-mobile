import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { LineChart } from '@/components/chart/chart';
import { ChartScrubGroup } from '@/components/chart/scrub';
import { ErrorState } from '@/components/error-state';
import {
  decimalsForStep,
  formatNumber,
  formatPercentTick,
  formatRelativeTime,
} from '@/components/format';
import { MetricCard } from '@/components/metric-card';
import { ChartSkeleton } from '@/components/skeleton';
import { TimeRangePicker } from '@/components/time-range-picker';
import type { MonitorHistoryRange, NetworkMonitor } from '@/hub';
import { seriesColors, space } from '@/theme/tokens';
import { useScheme } from '@/theme/use-palette';

import { formatLoss, formatResponse } from './model';
import { text } from './text';
import { useMonitorHistory } from './use-history';

/** As on the web dashboard, monitors have no 1 minute range. */
const ranges: MonitorHistoryRange[] = ['1h', '12h', '24h', '1w', '30d'];

const formatResponseTick = (value: number, step: number) =>
  `${formatNumber(value, decimalsForStep(step))} ms`;

/** Response time and packet loss of one monitor over a time range, scrubbing together. */
export function MonitorCharts({ monitor }: { monitor: NetworkMonitor }) {
  const scheme = useScheme();
  const colors = seriesColors[scheme];
  const [range, setRange] = useState<MonitorHistoryRange>('1h');
  const { id, systemId } = monitor;
  // The last hour gains a record with each result: load again when the monitor reports.
  const tick = range === '1h' ? String(monitor.updatedAt ?? '') : '';
  const history = useMonitorHistory({ id, systemId }, range, tick);
  // A monitor that checks less often than the range's records still draws one line.
  const expectedInterval = (monitor.intervalSeconds ?? 0) * 1000;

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
          <ChartSkeleton height={150} />
          <ChartSkeleton height={130} />
        </>
      ) : history.phase === 'failed' ? (
        <ErrorState
          title={text.charts.unavailable}
          message={text.problem(history.problem).message}
          onRetry={history.reload}
        />
      ) : (
        <>
          {history.failed ? (
            <View style={styles.stale} accessibilityRole="alert">
              <AppText variant="caption" color="attention" style={styles.flex}>
                {text.charts.stale(formatRelativeTime(history.data.loadedAt))}
              </AppText>
              <Button label={text.charts.tryAgain} onPress={history.reload} />
            </View>
          ) : null}
          <ChartScrubGroup end={history.data.loadedAt}>
            <MetricCard
              title={text.charts.response}
              value={monitor.responseMs === null ? null : formatResponse(monitor.responseMs)}>
              <LineChart
                title={text.charts.response}
                range={history.data.range}
                times={history.data.times}
                series={[
                  { label: text.charts.max, color: colors[1], values: history.data.maxMs },
                  { label: text.charts.average, color: colors[0], values: history.data.averageMs },
                  { label: text.charts.min, color: colors[2], values: history.data.minMs },
                ]}
                formatValue={formatResponse}
                formatTick={formatResponseTick}
                expectedInterval={expectedInterval}
                emptyText={text.charts.noData}
                height={150}
              />
            </MetricCard>
            <MetricCard
              title={text.charts.loss}
              value={monitor.loss1hPercent === null ? null : formatLoss(monitor.loss1hPercent)}>
              <LineChart
                title={text.charts.loss}
                range={history.data.range}
                times={history.data.times}
                series={[
                  { label: text.charts.loss, color: colors[3], values: history.data.lossPercent },
                ]}
                formatValue={formatLoss}
                formatTick={formatPercentTick}
                expectedInterval={expectedInterval}
                emptyText={text.charts.noData}
                yMin={0}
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
