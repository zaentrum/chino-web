import { useMemo } from 'react';
import { useContributions } from '../../hooks/useContributions';
import { sectionValues, titleSectionsOf } from '../../lib/titleSections';
import { AddonContent } from './AddonContent';

// An addon's sections on a title's page (docs/chino, addons in the apps,
// 19.5.2): after "More like this", or last on the page, a section for each
// contribution to `title.section`, three at the most - lines of facts, or a
// row of cards as a row of the page. A section shows when it is answered and
// holds something; one that waits, holds nothing or failed is left out with
// its heading. A card leads where its open says: a library title to the
// app's own title page, any other to the addon's page for it (19.5.4).

/**
 * The sections of the server's addons for the title of catalog id `title`,
 * as the page asks them (lib/titleSections.ts sectionTitleId).
 */
export function TitleSections({ title }: { title: string }) {
  const { contributions } = useContributions();
  const sections = useMemo(() => titleSectionsOf(contributions), [contributions]);
  const values = useMemo(() => sectionValues(title), [title]);
  return (
    <>
      {sections.map((c) => (
        <AddonContent key={`${c.addon}/${c.key} ${title}`} contribution={c} place="section" values={values} level={2} navigates />
      ))}
    </>
  );
}
