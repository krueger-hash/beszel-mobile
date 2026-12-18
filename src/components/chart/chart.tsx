import {
  Canvas,
  Circle,
  Group,
  Line,
  Path,
  RoundedRect,
  Skia,
  Text as SkiaText,
  vec,
  type SkFont,
  type SkPath,
} from '@shopify/react-native-skia';
import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { usePalette } from '@/theme/use-palette';

import { AppText } from '../app-text';
import { formatNumber, decimalsForStep } from '../format';
import { timeRangeInfo, type TimeRange } from '../time-range';
import { describeChart } from './describe';
import { useChartFont } from './font';
import { chartModel, type ChartModel } from './model';
import { maxReadoutSeries, readoutLines, readoutSlots } from './readout';
import { invert } from './scale';
import { useGroupEnd, useScrubTime } from './scrub';
import { extent, nearestIndex, type Point, type Value } from './series';
import { sameNumbers, sameSeries, useStable, useStableFormatter } from './stable';
import { formatScrubTime, formatTimeTick } from './time-ticks';

export interface ChartSeries {
  /** Name in the scrub readout and the spoken description, such as "Sent". */
  label: string;
  /** A palette colour; CPU, memory and disk keep their ring colours. */
  color: string;
  /** One value per time, null where the hub has no record. */
  values: readonly Value[];
}

export interface ChartProps {
  /** Spoken first in the description, such as "CPU". */
  title: string;
  range: TimeRange;
  /** Record times in ms since the epoch, ascending, shared by every series. */
  times: readonly number[];
  series: readonly ChartSeries[];
  /**
   * Turns a value into text for the readout and description, such as formatPercent. It may capture a unit
   * setting but no data: a chart keeps the old function while both format sample values alike.
   */
  formatValue: (value: number) => string;
  /**
   * Turns a value axis tick into text, given the distance between ticks, such as
   * formatPercentTick or formatBytesTick. Defaults to formatValue, falling back to plain numbers
   * with enough decimals when that would repeat a label.
   */
  formatTick?: (value: number, step: number) => string;
  /** Total height including the x axis. Default 160. */
  height?: number;
  /** Fixed ends for the value axis, such as 0 and 100 for percentages. */
  yMin?: number;
  yMax?: number;
  /** Fit the value axis to the data instead of starting at zero, as for temperatures. */
  yFit?: boolean;
  /**
   * Longest expected time between two records, when it is longer than the range's: a monitor
   * that checks every 5 minutes has one record per check in the last hour.
   */
  expectedInterval?: number;
  /** Values are bytes: the axis steps in round KB, MB, GB. */
  binary?: boolean;
  /**
   * End of the time axis in ms since the epoch; the axis covers the whole range before it.
   * Defaults to the end set by a ChartScrubGroup, else the time the chart mounted or the latest
   * record, whichever is later. Screens that refresh should pass the time of the refresh.
   */
  end?: number;
  showXAxis?: boolean;
  showYAxis?: boolean;
  /** Shown instead of the chart when no series has a value. */
  emptyText?: string;
  /** Overrides the generated spoken description. */
  accessibilityLabel?: string;
}

export interface LineChartProps extends ChartProps {
  /** Fills under each line. */
  area?: boolean;
  /** Draws each series on top of the ones before it, as filled bands. */
  stacked?: boolean;
}

export type BarChartProps = ChartProps & {
  /** Stacks several series in each bar. */
  stacked?: boolean;
};

/** Lines through time, with holes where data is missing, scrubbable with a finger. */
export function LineChart({ area = false, stacked = false, ...props }: LineChartProps) {
  return <Chart kind="line" area={area} stacked={stacked} {...props} />;
}

/** One bar per record, for values that change in steps. Missing records leave no bar. */
export function BarChart({ stacked = false, ...props }: BarChartProps) {
  return <Chart kind="bar" area={false} stacked={stacked} {...props} />;
}

interface InternalProps extends ChartProps {
  kind: 'line' | 'bar';
  area: boolean;
  stacked: boolean;
}

const plotTop = 8;
const lineWidth = 2;
/** Labels grow with the system font size up to 200 %; the axes make room and show fewer ticks. */
const maxLabelScale = 2;
const labelSize = 11;
/** A late evening in a long month: as wide as an x axis label gets. */
const widestTickSample = new Date(2000, 11, 28, 22, 58, 58).getTime();

/**
 * Stand-in for "now" as the end of the time axis when neither the chart nor its group sets one:
 * the time the chart mounted, moved forward whenever a newer record arrives.
 */
function useDefaultEnd(times: readonly number[]): number {
  const [mountedAt] = useState(() => Date.now());
  return Math.max(mountedAt, times.at(-1) ?? 0);
}

function Chart(props: InternalProps) {
  const { title, range, height = 160, showXAxis = true, showYAxis = true } = props;
  const times = useStable(props.times, sameNumbers);
  const series = useStable(props.series, sameSeries);
  const formatValue = useStableFormatter(props.formatValue);
  const formatTickProp = useStableFormatter(props.formatTick ?? ((v: number) => formatValue(v)), 1);
  const palette = usePalette();
  const { fontScale } = useWindowDimensions();
  const labelScale = Math.min(Math.max(fontScale, 1), maxLabelScale);
  const [width, setWidth] = useState(0);
  const font = useChartFont(12 * labelScale);

  const groupEnd = useGroupEnd();
  const defaultEnd = useDefaultEnd(times);
  const end = props.end ?? groupEnd ?? defaultEnd;
  const start = end - timeRangeInfo[range].span;

  const xAxisHeight = showXAxis ? Math.ceil(labelSize * 1.4 * labelScale) + 6 : 0;
  const plotBottom = Math.max(plotTop + 20, height - xAxisHeight - lineWidth);
  // Widest x label, from the character count of a wide sample in the phone's own clock style:
  // "22:58:58" or "10:58:58 PM", "28 Dec", "22:58" or "10:58 PM".
  const tickChars = formatTimeTick(widestTickSample, range).length;
  const tickLabelWidth = tickChars * labelSize * 0.62 * labelScale + 8;
  const hasData = useMemo(() => {
    const values = series.map((s) => s.values);
    return extent(values, times, start, end) !== null;
  }, [series, times, start, end]);

  const model = useMemo(
    () =>
      width > 0 && hasData
        ? chartModel({
            kind: props.kind,
            times,
            series: series.map((s) => s.values),
            range,
            stacked: props.stacked,
            area: props.area,
            plot: { left: lineWidth, top: plotTop, right: width - lineWidth, bottom: plotBottom },
            start,
            end,
            yMin: props.yMin,
            yMax: props.yMax,
            yFit: props.yFit,
            binary: props.binary,
            expectedInterval: props.expectedInterval,
            maxXTicks: Math.max(2, Math.floor(width / (tickLabelWidth + 16))),
            maxYIntervals: Math.max(
              1,
              Math.min(4, Math.floor((plotBottom - plotTop) / (labelSize * 2.6 * labelScale))),
            ),
          })
        : null,
    [
      width,
      hasData,
      props.kind,
      times,
      series,
      range,
      props.stacked,
      props.area,
      plotBottom,
      start,
      end,
      props.yMin,
      props.yMax,
      props.yFit,
      props.binary,
      props.expectedInterval,
      tickLabelWidth,
      labelScale,
    ],
  );

  const yLabels = useMemo(() => {
    if (!model) return [];
    const ticks = model.yTicks.slice(1);
    const texts = ticks.map((t) => formatTickProp(t, model.yStep));
    // A formatter that rounds too much would label several lines "0%"; fall back to numbers.
    const repeated = new Set(texts).size < texts.length;
    return ticks.map((tick, i) => ({
      tick,
      text: repeated ? formatNumber(tick, decimalsForStep(model.yStep)) : texts[i]!,
    }));
  }, [model, formatTickProp]);

  const description = useMemo(
    () =>
      props.accessibilityLabel ??
      describeChart({
        title,
        range,
        times,
        series,
        formatValue,
        span: { start, end },
        expectedInterval: props.expectedInterval,
      }),
    [
      props.accessibilityLabel,
      title,
      range,
      times,
      series,
      formatValue,
      start,
      end,
      props.expectedInterval,
    ],
  );

  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next !== width) setWidth(next);
  };

  if (!hasData) {
    return (
      <View
        style={[styles.empty, { minHeight: height }]}
        accessible
        accessibilityRole="image"
        accessibilityLabel={description}>
        <AppText color="textMuted" style={styles.emptyText}>
          {props.emptyText ?? 'No data for this time range'}
        </AppText>
      </View>
    );
  }

  return (
    <View
      style={{ height }}
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={description}>
      {model && (
        <ChartBody
          expectedInterval={props.expectedInterval}
          kind={props.kind}
          stacked={props.stacked}
          showYAxis={showYAxis}
          series={series}
          times={times}
          range={range}
          formatValue={formatValue}
          height={height}
          model={model}
          width={width}
          plotBottom={plotBottom}
          font={font}
          gridColor={palette.chartGrid}
          lineColor={palette.textMuted}
          readoutBackground={palette.raised}
          readoutText={palette.text}
        />
      )}
      {model && showYAxis && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {yLabels.map(({ tick, text }) => (
            <AppText
              key={tick}
              color="textMuted"
              maxFontSizeMultiplier={maxLabelScale}
              numberOfLines={1}
              style={[
                styles.yLabel,
                // A see-through plate in the card's colour keeps the label readable over the data.
                { top: scaleY(model, tick) + 2, backgroundColor: palette.card + 'B8' },
              ]}>
              {text}
            </AppText>
          ))}
        </View>
      )}
      {model && showXAxis && (
        <View pointerEvents="none" style={[styles.xAxis, { height: xAxisHeight }]}>
          {model.xTicks.map((tick) => {
            const left = Math.min(
              Math.max(0, scaleX(model, tick) - tickLabelWidth / 2),
              width - tickLabelWidth,
            );
            return (
              <AppText
                key={tick}
                color="textMuted"
                maxFontSizeMultiplier={maxLabelScale}
                numberOfLines={1}
                style={[styles.xLabel, { left, width: tickLabelWidth }]}>
                {formatTimeTick(tick, range)}
              </AppText>
            );
          })}
        </View>
      )}
    </View>
  );
}

function scaleX(model: ChartModel, time: number): number {
  const [d0, d1] = model.x.domain;
  const [r0, r1] = model.x.range;
  return r0 + ((time - d0) / (d1 - d0 || 1)) * (r1 - r0);
}

function scaleY(model: ChartModel, value: number): number {
  const [d0, d1] = model.y.domain;
  const [r0, r1] = model.y.range;
  return r0 + ((value - d0) / (d1 - d0 || 1)) * (r1 - r0);
}

function linePath(runs: Point[][]): SkPath {
  const path = Skia.PathBuilder.Make();
  for (const run of runs) {
    const [first, ...rest] = run;
    if (!first) continue;
    if (rest.length === 0) {
      // A lone record between two gaps would vanish as a line; show it as a dot.
      path.addCircle(first.x, first.y, lineWidth);
      continue;
    }
    path.moveTo(first.x, first.y);
    for (const p of rest) path.lineTo(p.x, p.y);
  }
  return path.detach();
}

function areaPath(runs: { top: Point[]; base: Point[] }[]): SkPath {
  const path = Skia.PathBuilder.Make();
  for (const { top, base } of runs) {
    if (top.length < 2) continue;
    path.moveTo(top[0]!.x, top[0]!.y);
    for (const p of top.slice(1)) path.lineTo(p.x, p.y);
    for (let i = base.length - 1; i >= 0; i--) path.lineTo(base[i]!.x, base[i]!.y);
    path.close();
  }
  return path.detach();
}

interface BodyProps {
  expectedInterval?: number;
  kind: 'line' | 'bar';
  stacked: boolean;
  showYAxis: boolean;
  series: readonly ChartSeries[];
  times: readonly number[];
  range: TimeRange;
  formatValue: (value: number) => string;
  height: number;
  model: ChartModel;
  width: number;
  plotBottom: number;
  font: SkFont | null;
  gridColor: string;
  lineColor: string;
  readoutBackground: string;
  readoutText: string;
}

const tick = () => {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
};

function ChartBody({
  expectedInterval = 0,
  kind,
  model,
  width,
  plotBottom,
  series,
  times,
  range,
  formatValue,
  height,
  stacked,
  font,
  showYAxis,
  gridColor,
  lineColor,
  readoutBackground,
  readoutText,
}: BodyProps) {
  const paths = useMemo(
    () => ({
      grid: (() => {
        const path = Skia.PathBuilder.Make();
        if (!showYAxis) return path.detach();
        for (const t of model.yTicks) {
          const y = Math.round(scaleY(model, t)) + 0.5;
          path.moveTo(0, y);
          path.lineTo(width, y);
        }
        return path.detach();
      })(),
      lines: model.lines.map(linePath),
      areas: model.areas.map(areaPath),
      bars: model.bars.map((rects) => {
        const path = Skia.PathBuilder.Make();
        for (const r of rects) {
          const radius = Math.min(2, r.width / 2, r.height / 2);
          path.addRRect(Skia.RRectXY(Skia.XYWHRect(r.x, r.y, r.width, r.height), radius, radius));
        }
        return path.detach();
      }),
    }),
    [model, width, showYAxis],
  );

  // Readout text for every record, prepared once so scrubbing does no formatting per frame.
  const lineHeight = font ? font.getSize() * 1.35 : 0;
  // Large text or a low chart fits fewer lines. Two go to the time and "and N more".
  const fitting = lineHeight ? Math.floor((plotBottom - plotTop - 8) / lineHeight) - 2 : 1;
  const maxNamed = Math.min(maxReadoutSeries, Math.max(1, fitting));
  const slots = readoutSlots(series.length, maxNamed);
  const readouts = useMemo(() => {
    const perRecord = times.map((time, i) =>
      readoutLines(formatScrubTime(time, range), series, i, formatValue, maxNamed),
    );
    const colorOf = (s: number) => (s < 0 ? readoutText : (series[s]?.color ?? readoutText));
    return {
      texts: perRecord.map((lines) => lines.map((l) => l.text)),
      colors: perRecord.map((lines) => lines.map((l) => colorOf(l.series))),
      widths: perRecord.map((lines) =>
        font ? Math.max(...lines.map((l) => font.measureText(l.text).width)) : 0,
      ),
    };
  }, [times, series, range, formatValue, font, readoutText, maxNamed]);

  const scrubTime = useScrubTime();
  const { pointX, pointY, x } = model;
  const maxDistance = Math.max(timeRangeInfo[range].expectedInterval, expectedInterval) * 1.5;
  const index = useDerivedValue(() => {
    const time = scrubTime.get();
    if (time < 0) return -1;
    const i = nearestIndex(times, time);
    if (i < 0 || Math.abs(times[i]! - time) > maxDistance) return -1;
    return i;
  });

  const gesture = usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-12, 12],
    onActivate: (event) => {
      'worklet';
      scrubTime.set(invert(x, event.x));
      scheduleOnRN(tick);
    },
    onUpdate: (event) => {
      'worklet';
      scrubTime.set(invert(x, event.x));
    },
    onFinalize: () => {
      'worklet';
      scrubTime.set(-1);
    },
  });

  const scrubX = useDerivedValue(() => (index.get() < 0 ? -100 : (pointX[index.get()] ?? -100)));
  const scrubOpacity = useDerivedValue(() => (index.get() < 0 ? 0 : 1));
  const p1 = useDerivedValue(() => vec(scrubX.get(), plotTop));
  const p2 = useDerivedValue(() => vec(scrubX.get(), plotBottom));
  const boxWidth = useDerivedValue(() => (readouts.widths[index.get()] ?? 0) + 16);
  const boxHeight = slots * lineHeight + 8;
  const boxX = useDerivedValue(() => {
    const w = boxWidth.get();
    const left = scrubX.get() + 8;
    return left + w > width ? scrubX.get() - 8 - w : left;
  });

  return (
    <GestureDetector gesture={gesture}>
      <View style={StyleSheet.absoluteFill}>
        <Canvas style={{ width, height }}>
          <Path path={paths.grid} color={gridColor} style="stroke" strokeWidth={1} />
          {kind === 'bar'
            ? paths.bars.map((path, s) => (
                <Path key={s} path={path} color={series[s]?.color ?? lineColor} />
              ))
            : series.map((s, i) => (
                <Group key={i}>
                  {paths.areas[i] && (
                    <Path path={paths.areas[i]} color={s.color} opacity={stacked ? 0.45 : 0.22} />
                  )}
                  <Path
                    path={paths.lines[i]!}
                    color={s.color}
                    style="stroke"
                    strokeWidth={lineWidth}
                    strokeJoin="round"
                    strokeCap="round"
                  />
                </Group>
              ))}
          <Group opacity={scrubOpacity}>
            <Line p1={p1} p2={p2} color={lineColor} strokeWidth={1} />
            {kind === 'line' &&
              series.map((s, i) => (
                <ScrubDot key={i} index={index} x={scrubX} ys={pointY[i] ?? []} color={s.color} />
              ))}
            {font && (
              <Group>
                <RoundedRect
                  x={boxX}
                  y={plotTop}
                  width={boxWidth}
                  height={boxHeight}
                  r={8}
                  color={readoutBackground}
                />
                {Array.from({ length: slots }, (_, line) => (
                  <ReadoutLine
                    key={line}
                    index={index}
                    line={line}
                    texts={readouts.texts}
                    colors={readouts.colors}
                    x={boxX}
                    y={plotTop + 4 + lineHeight * (line + 1) - lineHeight * 0.3}
                    font={font}
                    fallbackColor={readoutText}
                  />
                ))}
              </Group>
            )}
          </Group>
        </Canvas>
      </View>
    </GestureDetector>
  );
}

function ScrubDot({
  index,
  x,
  ys,
  color,
}: {
  index: SharedValue<number>;
  x: SharedValue<number>;
  ys: readonly number[];
  color: string;
}) {
  const cy = useDerivedValue(() => {
    const y = ys[index.get()];
    return y === undefined || Number.isNaN(y) ? -100 : y;
  });
  return <Circle cx={x} cy={cy} r={4} color={color} />;
}

function ReadoutLine({
  index,
  line,
  texts,
  colors,
  x,
  y,
  font,
  fallbackColor,
}: {
  index: SharedValue<number>;
  line: number;
  texts: readonly string[][];
  colors: readonly string[][];
  x: SharedValue<number>;
  y: number;
  font: SkFont;
  fallbackColor: string;
}) {
  const text = useDerivedValue(() => texts[index.get()]?.[line] ?? '');
  const color = useDerivedValue(() => colors[index.get()]?.[line] ?? fallbackColor);
  const textX = useDerivedValue(() => x.get() + 8);
  return <SkiaText x={textX} y={y} text={text} font={font} color={color} />;
}

const styles = StyleSheet.create({
  yLabel: {
    position: 'absolute',
    left: 0,
    fontSize: labelSize,
    paddingRight: 4,
    borderRadius: 4,
    overflow: 'hidden',
  },
  xAxis: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  xLabel: { position: 'absolute', bottom: 0, fontSize: labelSize, textAlign: 'center' },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 8 },
  emptyText: { textAlign: 'center' },
});
