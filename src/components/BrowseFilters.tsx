import { useEffect, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { FilterBar, Select, type FilterDef } from './designSystem';
import { cleared, DECADES, decadeOf, withDecade, type BrowseQuery, type BrowseSort } from '../lib/browse';
import { BROWSE_WORDS } from '../lib/chromeWords';
import { browseFiltersOffered } from '../lib/runtimeConfig';

interface BrowseFiltersProps {
  kind: 'movie' | 'series';
  value: BrowseQuery;
  onChange: (q: BrowseQuery) => void;
  /** "10", or "9 of 10" (lib/browse.ts countText); none until it is known. */
  count?: string;
}

const SORTS = (Object.keys(BROWSE_WORDS.sorts) as BrowseSort[]).map((value) => ({ value, label: BROWSE_WORDS.sorts[value] }));

/**
 * The filter bar above the grids of movies and shows (docs/chino, browse 5.3,
 * 5.4, 5.7; 5.C1), the design system's: the search, genres, decade, the sort
 * after the filters, the count and clear all. Narrower than 640 it folds all
 * but the search and the count behind "filters".
 *
 * A server without features.browse_filters takes one genre and no search:
 * the bar then has no search, and genres takes one choice.
 */
export function BrowseFilters({ kind, value, onChange, count }: BrowseFiltersProps) {
  const genres = useGenres();
  const full = browseFiltersOffered();

  const genreFilter: FilterDef = full
    ? {
        type: 'multiselect',
        id: 'genres',
        label: BROWSE_WORDS.genres,
        value: value.genres ?? [],
        options: genres.map((g) => ({ value: g, label: g })),
        onChange: (ticked) => onChange({ ...value, genres: ticked.length ? ticked : undefined }),
      }
    : {
        type: 'select',
        id: 'genres',
        label: BROWSE_WORDS.genres,
        value: value.genres?.[0] ?? '',
        options: [{ value: '', label: BROWSE_WORDS.any }, ...genres.map((g) => ({ value: g, label: g }))],
        onChange: (g) => onChange({ ...value, genres: g ? [g] : undefined }),
      };
  const decadeFilter: FilterDef = {
    type: 'select',
    id: 'decade',
    label: BROWSE_WORDS.decade,
    value: decadeOf(value),
    options: [{ value: '', label: BROWSE_WORDS.all }, ...DECADES.map((d) => ({ value: d.value, label: d.value }))],
    onChange: (d) => onChange(withDecade(value, d)),
  };

  return (
    <FilterBar
      className="mb-6"
      search={
        full
          ? {
              value: value.search ?? '',
              onChange: (search) => onChange({ ...value, search: search || undefined }),
              placeholder: BROWSE_WORDS.search[kind],
              label: BROWSE_WORDS.search[kind],
            }
          : undefined
      }
      filters={[genreFilter, decadeFilter]}
      onClearAll={() => onChange(cleared(value))}
      resultCount={count}
    >
      {/* The sort, after the filters: an order, not one of them, so never
          counted and never blue (5.7.2). It is drawn as the bar's facets
          are, by their classes. */}
      <label className="nc-filterbar__facet">
        <span className="nc-filterbar__facet-label">{BROWSE_WORDS.sort}</span>
        <Select
          options={SORTS}
          value={value.sort ?? 'title'}
          // title is the order the view starts with: nothing to ask for.
          onChange={(e) => onChange({ ...value, sort: e.target.value === 'title' ? undefined : (e.target.value as BrowseSort) })}
        />
      </label>
    </FilterBar>
  );
}

/** The server's genres, so the choices are what the library has. */
function useGenres(): string[] {
  const auth = useAuth();
  const [genres, setGenres] = useState<string[]>([]);

  useEffect(() => {
    if (auth.isLoading || !auth.isAuthenticated) return;
    fetch('/api/v1/genres', {
      headers: { Authorization: `Bearer ${auth.user?.access_token ?? ''}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setGenres(Array.isArray(j?.genres) ? j.genres : []))
      .catch(() => setGenres([]));
  }, [auth.isAuthenticated, auth.isLoading, auth.user?.access_token]);

  return genres;
}
