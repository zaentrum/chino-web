import { useEffect, useRef, useState, type RefObject } from 'react';
import { searchPosterWidth, wordsPause } from '../lib/searchGroups';

// An addon's group in search (lib/searchGroups.ts): the words it is asked
// with, and the width of its cards.

/**
 * The words the groups in search are asked with: the library's search's, a
 * quarter of a second after the last key, from the second character on;
 * null while there are none to ask with, and at once when the words change.
 */
export function useGroupWords(query: string): string | null {
  const [words, setWords] = useState<string | null>(null);
  const pause = useRef<ReturnType<typeof wordsPause> | null>(null);
  if (!pause.current) pause.current = wordsPause(setWords, window);
  useEffect(() => {
    pause.current?.typed(query);
  }, [query]);
  useEffect(() => () => pause.current?.stop(), []);
  return words;
}

/** The width the library's posters have in the search page `page`, in
 *  pixels, as its grid lays them out at the page's width and the person's
 *  text size; undefined until it is measured. */
export function useSearchPosterWidth(page: RefObject<HTMLElement>): number | undefined {
  const [width, setWidth] = useState<number | undefined>(undefined);
  useEffect(() => {
    const el = page.current;
    if (!el) return;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const wide = window.matchMedia('(min-width: 640px)').matches;
      const w = searchPosterWidth(el.clientWidth, rem, wide);
      setWidth(w > 0 ? w : undefined);
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [page]);
  return width;
}
