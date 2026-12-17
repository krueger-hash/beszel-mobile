import { useEffect } from 'react';
import {
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { radius, space } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { Card } from './card';

export interface SkeletonProps {
  width?: DimensionValue;
  height: number;
  /** Corner radius; half the height makes a pill, half the width of a square a circle. */
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

/** A placeholder block that pulses while content loads. Still under reduced motion. */
export function Skeleton({ width = '100%', height, borderRadius = 8, style }: SkeletonProps) {
  const palette = usePalette();
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (reducedMotion) return;
    pulse.set(
      withRepeat(
        withTiming(1, {
          duration: 900,
          easing: Easing.inOut(Easing.quad),
          reduceMotion: ReduceMotion.System,
        }),
        -1,
        true,
      ),
    );
  }, [pulse, reducedMotion]);
  const animated = useAnimatedStyle(() => ({ opacity: 1 - pulse.get() * 0.45 }));
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width, height, borderRadius, backgroundColor: palette.raised }, animated, style]}
    />
  );
}

/** A SystemCard's shape while the systems load. */
export function SystemCardSkeleton() {
  return (
    <Card style={styles.card} accessibilityLabel="Loading">
      <Skeleton width={86} height={86} borderRadius={43} />
      <Skeleton width="70%" height={18} style={styles.name} />
      <Skeleton width="50%" height={12} />
    </Card>
  );
}

/** A chart card's shape while its data loads. */
export function ChartSkeleton({ height = 160 }: { height?: number }) {
  return (
    <Card accessibilityLabel="Loading chart">
      <View style={styles.header}>
        <Skeleton width={60} height={16} />
        <Skeleton width={50} height={20} />
      </View>
      <Skeleton height={height} borderRadius={radius.card / 2} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, gap: space.sm, minHeight: 176 },
  name: { marginTop: space.sm },
  header: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: space.md },
});
