import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';
import { FilterBar, MultiSelect, Select } from '../src/components/designSystem';

// The design system's filter bar, multi select and select, in the app's theme,
// with made-up values. Nothing of the app draws them yet.
//
//   /design-system.html          a screen for a pointer and a keyboard
//   /design-system.html?screen=touch   the sizes of a screen made for touch

if (new URLSearchParams(location.search).get('screen') === 'touch') {
  document.documentElement.setAttribute('data-nc-screen', 'touch');
}

const KINDS = [
  { value: '', label: 'all' },
  { value: 'movie', label: 'movies' },
  { value: 'series', label: 'shows' },
];
const GENRES = [
  { value: 'animation', label: 'animation', count: 12 },
  { value: 'comedy', label: 'comedy', count: 7 },
  { value: 'drama', label: 'drama', count: 31 },
  { value: 'fantasy', label: 'fantasy', count: 4 },
  { value: 'science fiction', label: 'science fiction', count: 9 },
];
const SORTS = [
  { value: 'title', label: 'title' },
  { value: 'added', label: 'added' },
  { value: 'year', label: 'year' },
];

function Trial() {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [genres, setGenres] = useState<string[]>([]);
  const [alone, setAlone] = useState<string[]>([]);
  const [sort, setSort] = useState('title');

  return (
    <main className="max-w-5xl mx-auto p-4 space-y-8">
      <h1 className="font-mono text-2xl font-semibold text-chino-fg">design system</h1>

      <section className="space-y-3">
        <h2 className="font-mono text-sm text-chino-muted">filter bar</h2>
        <FilterBar
          search={{ value: search, onChange: setSearch, placeholder: 'search titles' }}
          filters={[
            { type: 'select', id: 'kind', label: 'kind', value: kind, onChange: setKind, options: KINDS },
            { type: 'multiselect', id: 'genre', label: 'genre', value: genres, onChange: setGenres, options: GENRES },
          ]}
          onClearAll={() => {
            setSearch('');
            setKind('');
            setGenres([]);
          }}
          resultCount="63 titles"
        />
      </section>

      <section className="space-y-3">
        <h2 className="font-mono text-sm text-chino-muted">multi select, select</h2>
        <div className="flex flex-wrap items-center gap-3">
          <MultiSelect label="genre" options={GENRES} value={alone} onChange={setAlone} />
          <Select aria-label="sort" options={SORTS} value={sort} onChange={(e) => setSort(e.target.value)} />
        </div>
      </section>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 font-mono text-xs text-chino-muted">
        {(
          [
            ['search', search],
            ['kind', kind],
            ['genre', genres.join(', ')],
            ['genre alone', alone.join(', ')],
            ['sort', sort],
          ] as const
        ).map(([name, value]) => (
          <div key={name} className="contents">
            <dt>{name}</dt>
            <dd data-value={name} className="text-chino-fg">{value || 'any'}</dd>
          </div>
        ))}
      </dl>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Trial />
  </StrictMode>,
);
