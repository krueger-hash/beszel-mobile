import { memo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { BarChart, LineChart } from '@/components/chart/chart';
import { MetricCard } from '@/components/metric-card';
import { SegmentedControl } from '@/components/segmented-control';
import type { TimeRange } from '@/components/time-range';
import { space } from '@/theme/tokens';

import type { ChartSpec } from './chart-specs';
import { strings } from './strings';

export interface ChartCardProps {
  spec: ChartSpec;
  range: TimeRange;
}

/** One metric: its name and latest value, a choice of views when it has several, its chart. */
export const ChartCard = memo(function ChartCard({ spec, range }: ChartCardProps) {
  const [viewKey, setViewKey] = useState(spec.views[0]?.key ?? '');
  const current = spec.views.find((v) => v.key === viewKey) ?? spec.views[0];
  if (!current) return null;
  const { view } = current;
  const Chart = view.kind === 'bar' ? BarChart : LineChart;
  return (
    <MetricCard title={spec.title} titleColor={spec.titleColor} value={spec.value}>
      {spec.views.length > 1 && (
        <SegmentedControl
          segments={spec.views.map((v) => ({ value: v.key, label: v.label }))}
          value={current.key}
          onChange={setViewKey}
          style={styles.views}
        />
      )}
      <Chart
        title={current.label ? `${spec.title}, ${current.label}` : spec.title}
        range={range}
        times={view.times}
        series={view.series}
        formatValue={view.formatValue}
        formatTick={view.formatTick}
        yMin={view.yMin}
        yMax={view.yMax}
        yFit={view.yFit}
        binary={view.binary}
        stacked={view.stacked}
        {...(view.kind === 'line' ? { area: view.area } : {})}
        height={spec.height}
        emptyText={strings.charts.noData}
      />
    </MetricCard>
  );
});

const styles = StyleSheet.create({ views: { marginBottom: space.md } });
