import { createContext, useContext, type PropsWithChildren } from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';

/** The time being scrubbed, in ms since the epoch, or -1 when no finger is on a chart. */
export type ScrubTime = SharedValue<number>;

interface Group {
  time: ScrubTime;
  end: number;
}

const ScrubContext = createContext<Group | null>(null);

export interface ChartScrubGroupProps {
  /**
   * Where every chart in the group ends, in ms since the epoch, so their time axes line up. Pass
   * the time of the last refresh, or the age of saved data: the hub's records for different
   * charts carry different times, so the charts cannot agree on it themselves.
   */
  end: number;
}

/**
 * Charts inside share one scrub position: a finger on one chart shows the same moment on all of
 * them. Charts outside any group scrub on their own.
 */
export function ChartScrubGroup({ end, children }: PropsWithChildren<ChartScrubGroupProps>) {
  const time = useSharedValue(-1);
  return <ScrubContext value={{ time, end }}>{children}</ScrubContext>;
}

/** The group's scrub position, or a chart's own when it is not in a group. */
export function useScrubTime(): ScrubTime {
  const group = useContext(ScrubContext);
  const own = useSharedValue(-1);
  return group?.time ?? own;
}

/** The end time the chart's group sets, if any. */
export function useGroupEnd(): number | undefined {
  return useContext(ScrubContext)?.end;
}
