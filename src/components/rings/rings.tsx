/*
 * Rings are drawn with react-native-svg, not Skia, at every size.
 *
 * A Skia <Canvas> on Android is backed by its own TextureView (or SurfaceView when opaque): a
 * separate GPU surface and buffer queue per canvas, composited by the system on every frame. The
 * systems screen shows up to ~20 ring sets at once in a recycling list, and each recycle would
 * tear down and set up such a surface. SVG instead draws into the ordinary view hierarchy with the
 * Android Canvas in onDraw, costs nothing extra while idle, and Reanimated can still drive its
 * stroke offsets on the UI thread. One shared Skia canvas behind the list was the third option; it
 * would have to track every cell's scroll position by hand, which is fragile with FlashList's
 * recycling, for no gain at six circles per set. Charts, which draw hundreds of points, use Skia.
 */
import { useLayoutEffect, useRef } from 'react';
import { View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, G } from 'react-native-svg';

import type { Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { describeRings, ringArc, ringLayout, ringMetrics, type RingMetric } from './ring-geometry';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const tracks: Record<RingMetric, keyof Palette> = {
  cpu: 'cpuTrack',
  memory: 'memoryTrack',
  disk: 'diskTrack',
};

export type RingValues = Record<RingMetric, number | null>;

export interface RingsProps {
  /** Width and height in dp. */
  size: number;
  /** Percentages from 0 to 100, or null for none: down, paused and pending systems. */
  values: RingValues | null;
  /**
   * Who the values belong to. When it changes, as when a list recycles a cell for another
   * system, the rings jump to the new values instead of animating from the old system's.
   */
  identity?: string;
  /** Hides the rings from screen readers when a parent already reads the values. */
  decorative?: boolean;
  style?: ViewStyle;
}

const timing = {
  duration: 650,
  easing: Easing.out(Easing.cubic),
  reduceMotion: ReduceMotion.System,
};

/** Three concentric rings for CPU, memory and disk, outside in. */
export function Rings({ size, values, identity, decorative = false, style }: RingsProps) {
  const palette = usePalette();
  const { strokeWidth, radii } = ringLayout(size);
  const centre = size / 2;
  const label = describeRings(values);
  return (
    <View
      style={[{ width: size, height: size }, style]}
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : 'image'}
      accessibilityLabel={decorative ? undefined : label}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'auto'}>
      <Svg width={size} height={size}>
        <G rotation={-90} origin={`${centre}, ${centre}`}>
          {ringMetrics.map((metric, index) => {
            const radius = radii[index] ?? 0;
            return (
              <G key={metric}>
                <Circle
                  cx={centre}
                  cy={centre}
                  r={radius}
                  fill="none"
                  stroke={values ? palette[tracks[metric]] : palette.ringTrack}
                  strokeWidth={strokeWidth}
                />
                {values && (
                  <RingArc
                    value={values[metric]}
                    identity={identity}
                    centre={centre}
                    radius={radius}
                    strokeWidth={strokeWidth}
                    color={palette[metric]}
                  />
                )}
              </G>
            );
          })}
        </G>
      </Svg>
    </View>
  );
}

interface RingArcProps {
  value: number | null;
  identity: string | undefined;
  centre: number;
  radius: number;
  strokeWidth: number;
  color: string;
}

function RingArc({ value, identity, centre, radius, strokeWidth, color }: RingArcProps) {
  const target = value ?? 0;
  const progress = useSharedValue(target);
  useAnimatedTarget(progress, target, identity);
  const circumference = 2 * Math.PI * radius;
  const animatedProps = useAnimatedProps(() => {
    const arc = ringArc(progress.get(), radius, strokeWidth);
    return {
      strokeDashoffset: circumference - arc.dash,
      strokeOpacity: arc.visible ? 1 : 0,
    };
  });
  return (
    <AnimatedCircle
      cx={centre}
      cy={centre}
      r={radius}
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeDasharray={[circumference, circumference]}
      animatedProps={animatedProps}
    />
  );
}

/**
 * Moves a shared value to `target` on the UI thread. It jumps instead when reduced motion is on
 * or `identity` changed since the last render.
 */
function useAnimatedTarget(value: SharedValue<number>, target: number, identity?: string) {
  const reducedMotion = useReducedMotion();
  const lastIdentity = useRef(identity);
  // Before paint, so a recycled cell never shows the previous system's rings for a frame.
  useLayoutEffect(() => {
    const recycled = lastIdentity.current !== identity;
    lastIdentity.current = identity;
    if (recycled || reducedMotion) value.set(target);
    else value.set(withTiming(target, timing));
  }, [value, target, identity, reducedMotion]);
}
