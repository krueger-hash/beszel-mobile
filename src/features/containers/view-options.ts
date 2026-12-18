/** Search, sort and grouping of the containers list; kept while the app runs. */
import { create } from 'zustand';

import type { GroupKey, SortKey } from './model';

interface ViewOptions {
  query: string;
  sort: SortKey;
  group: GroupKey;
  setQuery(query: string): void;
  setSort(sort: SortKey): void;
  setGroup(group: GroupKey): void;
}

export const useViewOptions = create<ViewOptions>()((set) => ({
  query: '',
  sort: 'name',
  group: 'none',
  setQuery: (query) => set({ query }),
  setSort: (sort) => set({ sort }),
  setGroup: (group) => set({ group }),
}));

/** Back to the defaults, for tests. */
export function resetViewOptions() {
  useViewOptions.setState({ query: '', sort: 'name', group: 'none' });
}
