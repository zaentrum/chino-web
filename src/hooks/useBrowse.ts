import { useState } from 'react';
import { usePagedItems, useViewTotal } from './useItems';
import { browseFilter, countText, isFiltered, type BrowseQuery } from '../lib/browse';

/**
 * What movies and shows share: what the person set in the filter bar, the
 * grid's pages for it, and the bar's count (docs/chino, browse 5.7; 5.C1).
 */
export function useBrowse(type: 'movie' | 'series', pageSize: number) {
  const [query, setQuery] = useState<BrowseQuery>({});
  const paged = usePagedItems(type, pageSize, browseFilter(query));
  const viewTotal = useViewTotal(type, isFiltered(query));
  return { ...paged, query, setQuery, count: countText(query, paged.total, viewTotal) };
}
