import type { PackageUpdate } from '@/hub';

import { text } from './text';
import { classifyVersionChange, type VersionChange } from './version-change';

export interface UpdateRow extends PackageUpdate {
  change: VersionChange;
}

const changeRank: Record<VersionChange, number> = {
  major: 0,
  minor: 1,
  patch: 2,
  revision: 3,
  other: 4,
};

/** Every search word must appear in the name or a version. */
export function matchesQuery(pkg: PackageUpdate, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [
    pkg.name,
    pkg.currentVersion ?? '',
    pkg.newVersion,
    pkg.security ? text.security : '',
  ]
    .join(' ')
    .toLowerCase();
  return words.every((w) => haystack.includes(w));
}

/** Security updates first, then bigger changes first, then by name; filtered by the search. */
export function buildUpdateList(packages: readonly PackageUpdate[], query: string): UpdateRow[] {
  return packages
    .filter((p) => matchesQuery(p, query))
    .map((p) => ({ ...p, change: classifyVersionChange(p.currentVersion, p.newVersion) }))
    .sort(
      (a, b) =>
        Number(b.security) - Number(a.security) ||
        changeRank[a.change] - changeRank[b.change] ||
        a.name.localeCompare(b.name),
    );
}
