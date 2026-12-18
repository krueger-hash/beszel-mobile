import { useEffect, useState } from 'react';

import type { ConnectionState } from '@/hub';

import { text } from './text';

/** Re-renders every `ms`, for ages such as "Saved data from 3 min ago". */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

/** Saved data younger than this, shown while a fresh load runs, needs no banner. */
export const RECENT_MS = 60_000;

export function staleReason(connection: ConnectionState): string {
  if (connection === 'connecting' || connection === 'reconnecting')
    return text.staleReason.connecting;
  if (connection === 'unreachable' || connection === 'background') {
    return text.staleReason.unreachable;
  }
  if (connection === 'signInRequired') return text.staleReason.signInRequired;
  return text.staleReason.other;
}
