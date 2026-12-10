import { useCallback, useEffect, useMemo, useState } from 'react';
import { useContributions } from '../../hooks/useContributions';
import { counted, forgotten, groupKey, libraryDoneFor, saidFor, searchGroupsOf, type GroupCounts } from '../../lib/searchGroups';
import type { Contribution } from '../../lib/contributions';
import { AddonContent } from './AddonContent';

// An addon's group in search (docs/chino, addons in the apps, 19.5.1): after
// the library's own results, a group for each contribution to
// `search.group`, two at the most, headed by the addon's name and the group's
// title - one line of up to 20 cards at the width of the library's posters,
// scrolling sideways. A group shows when it is answered and holds something;
// one that waits, holds nothing, failed or wasn't answered within 3 seconds
// is left out with its heading. A card leads where its open says: a library
// title to the app's own title page, any other to the addon's page for it
// (19.5.1, 19.5.4).

/**
 * The groups of the server's addons for `words`, the words of the library's
 * search as the groups are asked with them (useGroupWords); none for null.
 * A screen reader hears them once the library's search is done
 * (`libraryDone`), so after its count: each group's heading and how many it
 * holds - once for the words, not again when the library searches again for
 * them.
 */
export function SearchGroups({ words, libraryDone, cardWidth }: { words: string | null; libraryDone: boolean; cardWidth?: number }) {
  const { contributions } = useContributions();
  const groups = useMemo(() => searchGroupsOf(contributions), [contributions]);
  // How many cards each group shows, by the group and its words.
  const [counts, setCounts] = useState<GroupCounts>({});
  const count = useCallback(
    (key: string, n: number | null) => setCounts((was) => (n === null ? forgotten(was, key) : counted(was, key, n))),
    [],
  );
  // The words the library's search is done for, kept while it searches
  // again for them.
  const [doneFor, setDoneFor] = useState<string | null>(null);
  const nowDoneFor = libraryDoneFor(doneFor, words, libraryDone);
  if (nowDoneFor !== doneFor) setDoneFor(nowDoneFor);
  const shown = words ? groups : [];
  const said = saidFor(shown, words, counts, nowDoneFor !== null && nowDoneFor === words);
  return (
    <>
      {shown.map((c) => (
        <SearchGroup key={groupKey(c, words!)} contribution={c} words={words!} cardWidth={cardWidth} count={count} />
      ))}
      {/* Said after the library's count, as the groups are answered: not
          drawn, as the headings say it. */}
      <p role="status" className="sr-only">
        {said}
      </p>
    </>
  );
}

function SearchGroup({
  contribution,
  words,
  cardWidth,
  count,
}: {
  contribution: Contribution;
  words: string;
  cardWidth?: number;
  count: (key: string, n: number | null) => void;
}) {
  const values = useMemo(() => ({ words }), [words]);
  const key = groupKey(contribution, words);
  const onCount = useCallback((n: number) => count(key, n), [count, key]);
  // A group that goes takes its count with it.
  useEffect(() => () => count(key, null), [count, key]);
  return (
    <div className="mt-8 empty:hidden">
      <AddonContent contribution={contribution} place="group" values={values} level={2} cardWidth={cardWidth} onCount={onCount} navigates />
    </div>
  );
}
