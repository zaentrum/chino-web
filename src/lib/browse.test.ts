// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browseFilter, cleared, countText, DECADES, decadeOf, filterParams, isFiltered, withDecade } from './browse.ts';
import { BROWSE_WORDS } from './chromeWords.ts';
import { featuresFrom } from './runtimeConfig.ts';
import { freshPaging, pageLoaded, pageRequested } from './paging.ts';

test("5.C1: the server's total goes with the page it came with; none where it gave none", () => {
  const page = pageLoaded(freshPaging<{ id: string }>('a'), 'a', 0, [{ id: '1' }], 48, 7);
  assert.equal(page.total, 7);
  // The next page under the same key is still the same list.
  assert.equal(pageRequested(page, 'a').total, 7);
  // Another filter's list has no total yet, and an older server never one.
  assert.equal(pageRequested(page, 'b').total, undefined);
  assert.equal('total' in pageLoaded(freshPaging<{ id: string }>('a'), 'a', 0, [], 48), false);
});

test("5.C1: the bar's search and several genres only where /api/config says features.browse_filters", () => {
  assert.equal(featuresFrom({ features: { browse_filters: true } }).browseFilters, true);
  for (const raw of [null, {}, { features: {} }, { features: { browse_filters: 'true' } }, { features: { browse_filters: false } }]) {
    assert.equal(featuresFrom(raw).browseFilters, false, JSON.stringify(raw));
  }
});

const asked = (q: Parameters<typeof browseFilter>[0]) => {
  const params = new URLSearchParams();
  filterParams(params, browseFilter(q));
  return params.toString();
};

test('5.C1: the words of 5.11, lowercase', () => {
  assert.deepEqual(BROWSE_WORDS, {
    search: { movie: 'search movies', series: 'search shows' },
    genres: 'genres',
    any: 'any',
    decade: 'decade',
    all: 'all',
    decades: ['2020s', '2010s', '2000s', '1990s', '1980s', 'before 1980'],
    sort: 'sort',
    sorts: { title: 'title', newest: 'newest added', rating: 'rating', year: 'year (newest)' },
    of: 'of',
  });
});

test('5.C1: genre once for each ticked, the search as title_contains, trimmed', () => {
  assert.equal(asked({ genres: ['Drama', 'Science Fiction'], search: '  night ' }), 'genre=Drama&genre=Science+Fiction&title_contains=night');
  assert.equal(asked({ genres: [], search: '   ' }), '');
  assert.equal(asked({}), '');
  // The same list, so the same key of its pages.
  assert.equal(JSON.stringify(browseFilter({ genres: [], search: ' ' })), '{}');
  assert.equal(asked({ sort: 'newest' }), 'sort=newest');
});

test('5.C1, 5.7.1: each decade by its years, before 1980 every year before it', () => {
  assert.deepEqual(DECADES.map((d) => d.value), [...BROWSE_WORDS.decades]);
  assert.equal(asked(withDecade({}, '1990s')), 'year_min=1990&year_max=1999');
  assert.equal(asked(withDecade({ yearMin: 1990, yearMax: 1999 }, 'before 1980')), 'year_max=1979');
  assert.equal(asked(withDecade({ yearMax: 1979 }, '')), '');
  for (const d of DECADES) assert.equal(decadeOf(withDecade({}, d.value)), d.value);
  assert.equal(decadeOf({}), '');
});

test('5.C1: the sort is no filter, and clear all leaves it', () => {
  assert.equal(isFiltered({ sort: 'rating' }), false);
  assert.equal(isFiltered({ search: ' ' }), false);
  for (const q of [{ search: 'a' }, { genres: ['Drama'] }, { yearMin: 2000, yearMax: 2009 }, { yearMax: 1979 }]) {
    assert.equal(isFiltered(q), true, JSON.stringify(q));
  }
  assert.deepEqual(cleared({ search: 'a', genres: ['Drama'], yearMax: 1979, sort: 'year' }), { sort: 'year' });
  assert.deepEqual(cleared({ search: 'a' }), {});
});

test("5.C1: the count says what is left of the view's titles, or nothing without the figures", () => {
  assert.equal(countText({}, 10, undefined), '10');
  assert.equal(countText({ sort: 'year' }, 2500, undefined), '2,500');
  assert.equal(countText({ genres: ['Drama'] }, 9, 10), '9 of 10');
  assert.equal(countText({ genres: ['Drama'] }, 0, 10), '0 of 10');
  // Still loading, an older server, or the view's own total not there.
  assert.equal(countText({}, undefined, 10), undefined);
  assert.equal(countText({ genres: ['Drama'] }, 9, undefined), undefined);
});
