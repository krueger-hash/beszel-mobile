/**
 * Every word the package updates feature shows or speaks, in one place for translation.
 * Package names, versions and the package manager's name are shown as they come.
 */
import type { DetailProblem } from '@/hub';

import type { VersionChange } from './version-change';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const text = {
  title: 'Package updates',
  sectionHint: 'Opens the list of package updates',
  summary: (n: number) => `${n} pending ${plural(n, 'update', 'updates')}`,
  securityCount: (n: number) => `${n} security`,
  securityUnknown: 'This package manager does not mark security updates.',
  securityNotMarked:
    'The security count comes from the package manager, which does not say which packages these updates are for. No package below is marked.',
  checked: (when: string) => `Checked ${when}`,
  searchPlaceholder: 'Search package or version',
  security: 'Security',
  current: 'Installed',
  next: 'New',
  unknownVersion: 'unknown',
  change: {
    major: 'Major',
    minor: 'Minor',
    patch: 'Patch',
    revision: 'Revision',
    other: null,
  } satisfies Record<VersionChange, string | null>,
  spokenRow(parts: {
    name: string;
    security: boolean;
    current: string;
    next: string;
    change: string | null;
  }): string {
    return [
      parts.name,
      parts.security ? 'security' : null,
      parts.change ? `${parts.change.toLowerCase()} update` : null,
      `from ${parts.current} to ${parts.next}`,
    ]
      .filter(Boolean)
      .join(', ');
  },

  // States
  loading: 'Loading package updates',
  upToDateTitle: 'Up to date',
  upToDateMessage: 'The agent found no pending package updates in its last check.',
  noMatchTitle: 'No matches',
  noMatchMessage: (query: string) => `No package or version matches “${query}”.`,
  clearSearch: 'Clear search',
  noSystemTitle: 'System not found',
  noSystemMessage: 'This system is no longer on the hub, or you no longer see it.',
  staleReason: "Can't load fresh data.",

  problem(problem: DetailProblem): { title: string; message: string } {
    switch (problem) {
      case 'detailsUnavailable':
        return {
          title: 'Not available',
          message:
            'This hub does not answer requests for package updates. It may be too old, or something between you and the hub blocks them.',
        };
      case 'agentFailed':
        return {
          title: "The agent didn't answer",
          message: 'Its system may be down, or its agent is too old to list updates.',
        };
      case 'unreachable':
        return { title: "Can't reach this hub", message: 'Check the address or your connection.' };
      case 'signInRequired':
        return { title: 'Sign in again', message: 'Sign in again in Settings to see this.' };
      case 'notFound':
      case 'forbidden':
        return {
          title: 'Not available',
          message: 'The hub does not show this to your account, or the system was removed.',
        };
      default:
        return { title: 'Something went wrong', message: 'Try again in a moment.' };
    }
  },
} as const;
