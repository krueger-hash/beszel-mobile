import { useEffect, useState } from 'react';

/** The time now, updated every `ms` so durations such as "Down for 12 min" keep up. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}
