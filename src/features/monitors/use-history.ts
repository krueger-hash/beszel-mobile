import { useCallback, useEffect, useState } from 'react';

import {
  monitors,
  type ActionProblem,
  type MonitorHistory,
  type MonitorHistoryRange,
  type MonitorRef,
} from '@/hub';

export type HistoryState =
  | { phase: 'loading' }
  | {
      phase: 'ready';
      data: MonitorHistory & { range: MonitorHistoryRange };
      /** The last reload failed; `data` is from before it. */
      failed: ActionProblem | null;
    }
  | { phase: 'failed'; problem: ActionProblem };

interface Held {
  key: string | null;
  state: HistoryState;
}

/**
 * One monitor's history for a time range, kept in memory while the screen shows it.
 *
 * - Another monitor or range starts over: it shows loading, never the answer for the old one.
 * - A new `tick`, or `reload()`, loads again and keeps showing the earlier data meanwhile. If
 *   that fails, the earlier data stays, with `failed` set.
 */
export function useMonitorHistory(
  ref: MonitorRef | null,
  range: MonitorHistoryRange,
  tick: string,
): HistoryState & { reload(): void } {
  const key = ref ? `${ref.id}|${range}` : null;
  const [held, setHeld] = useState<Held>({ key: null, state: { phase: 'loading' } });
  const [attempt, setAttempt] = useState(0);
  const id = ref?.id;
  const systemId = ref?.systemId;

  useEffect(() => {
    if (key === null || id === undefined || systemId === undefined) return;
    let current = true;
    void monitors.loadHistory({ id, systemId }, range).then((result) => {
      if (!current) return;
      setHeld((prev) => {
        const before = prev.key === key && prev.state.phase === 'ready' ? prev.state : null;
        if (result.ok) {
          return { key, state: { phase: 'ready', data: { ...result.data, range }, failed: null } };
        }
        if (before) return { key, state: { ...before, failed: result.problem } };
        return { key, state: { phase: 'failed', problem: result.problem } };
      });
    });
    return () => {
      current = false;
    };
  }, [key, id, systemId, range, attempt, tick]);

  const reload = useCallback(() => setAttempt((a) => a + 1), []);
  const state: HistoryState = held.key === key ? held.state : { phase: 'loading' };
  return { ...state, reload };
}
