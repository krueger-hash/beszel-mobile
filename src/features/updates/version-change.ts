/**
 * How big a package update is, judged from its version strings the way the web dashboard
 * does (Beszel 0.21.2 `internal/site/src/lib/package-updates.ts`).
 *
 * - major / minor / patch: the first differing number of the upstream version
 * - revision: same upstream version, only the distribution's packaging changed
 * - other: anything that can't be judged safely (unknown current version, epoch change,
 *   calendar versions, pre-release suffixes, downgrades)
 */
export type VersionChange = 'major' | 'minor' | 'patch' | 'revision' | 'other';

interface SplitVersion {
  epoch: number;
  upstream: string;
  revision: string;
}

/**
 * Splits Debian (`1:2.3.4-1ubuntu1`), RPM, pacman, apk (`1.2.5-r3`) and xbps (`26.2.4_1`)
 * versions. The revision follows the last `-`, or the last `_` for xbps.
 */
function splitVersion(version: string): SplitVersion {
  let epoch = 0;
  const epochMatch = /^(\d+):/.exec(version);
  if (epochMatch) {
    epoch = Number(epochMatch[1]);
    version = version.slice(epochMatch[0].length);
  }
  let sep = version.lastIndexOf('-');
  if (sep < 0) sep = version.lastIndexOf('_');
  if (sep > 0) return { epoch, upstream: version.slice(0, sep), revision: version.slice(sep + 1) };
  return { epoch, upstream: version, revision: '' };
}

/** Leading numbers this big look like dates or years, where a change is not a major upgrade. */
const CALENDAR_VERSION_MIN = 1000;

export function classifyVersionChange(
  current: string | null | undefined,
  next: string | null | undefined,
): VersionChange {
  const from = current?.trim();
  const to = next?.trim();
  if (!from || !to || from === to) return 'other';
  const a = splitVersion(from);
  const b = splitVersion(to);
  if (a.epoch !== b.epoch) return 'other';
  if (a.upstream === b.upstream) return a.revision !== b.revision ? 'revision' : 'other';
  const aMatch = /^\d+(?:\.\d+)*/.exec(a.upstream);
  const bMatch = /^\d+(?:\.\d+)*/.exec(b.upstream);
  if (!aMatch || !bMatch) return 'other';
  const aParts = aMatch[0].split('.').map(Number);
  const bParts = bMatch[0].split('.').map(Number);
  if (aParts[0]! >= CALENDAR_VERSION_MIN || bParts[0]! >= CALENDAR_VERSION_MIN) return 'other';
  const length = Math.max(aParts.length, bParts.length);
  for (let i = 0; i < length; i++) {
    const x = aParts[i] ?? 0;
    const y = bParts[i] ?? 0;
    if (x === y) continue;
    if (y < x) return 'other';
    return i === 0 ? 'major' : i === 1 ? 'minor' : 'patch';
  }
  // Same numbers, so only a suffix such as `~rc1` or `+dfsg` changed.
  return 'other';
}
