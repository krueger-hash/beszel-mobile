import { useCallback, useEffect, useRef, useState } from 'react';

import type { ContainerDetailProblem, ContainerDetailResult } from '@/hub';

export type DetailState<T> =
  | { phase: 'loading' }
  | {
      phase: 'ready';
      data: T;
      refreshing: boolean;
      /** The last reload failed; `data` is from before it. */
      failed: ContainerDetailProblem | null;
    }
  | { phase: 'failed'; problem: ContainerDetailProblem; refreshing: boolean };

interface Held<T> {
  key: string | null;
  state: DetailState<T>;
}

/**
 * Loads something on demand and keeps it in memory only, never in storage: container info and
 * logs can hold secrets.
 *
 * - A new `key` (another container, another time range) starts over: it shows loading, never
 *   the answer for the old key.
 * - A new `refresh` value, or `reload()`, loads again for the same key and keeps showing what
 *   is there meanwhile. If that reload fails, the earlier data stays, with `failed` set.
 */
export function useDetail<T>(
  key: string | null,
  load: () => Promise<ContainerDetailResult<T>>,
  refresh: string = '',
): DetailState<T> & { reload(): void } {
  const [held, setHeld] = useState<Held<T>>({ key: null, state: { phase: 'loading' } });
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    if (key === null) return;
    let current = true;
    void loadRef.current().then((result) => {
      if (!current) return;
      setHeld((prev) => {
        const before = prev.key === key && prev.state.phase === 'ready' ? prev.state : null;
        if (result.ok) {
          return {
            key,
            state: { phase: 'ready', data: result.data, refreshing: false, failed: null },
          };
        }
        if (before) return { key, state: { ...before, refreshing: false, failed: result.problem } };
        return { key, state: { phase: 'failed', problem: result.problem, refreshing: false } };
      });
    });
    return () => {
      current = false;
    };
  }, [key, attempt, refresh]);

  const reload = useCallback(() => {
    setHeld((h) =>
      h.state.phase === 'loading' ? h : { ...h, state: { ...h.state, refreshing: true } },
    );
    setAttempt((a) => a + 1);
  }, []);

  const state: DetailState<T> = held.key === key ? held.state : { phase: 'loading' };
  return { ...state, reload };
}
