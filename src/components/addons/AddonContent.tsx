import { useEffect, type ReactNode } from 'react';
import type { Contribution } from '../../lib/contributions';
import { cardsShown, type Place } from '../../lib/contributionContent';
import { useContributionContent } from '../../hooks/useContributionContent';
import { AddonBlocks, AddonEmpty, AddonFailed, AddonHeading, type OnAction, type OnOpen } from './AddonParts';
import { CardsTemplate, DetailTemplate, FactsTemplate, ListTemplate, RowsTemplate } from './AddonTemplates';

// A contribution in its place (docs/chino, addons in the apps, 19.5 and
// 19.12): its content asked for when the place opens, drawn with its
// template, in the state the read is in. A group in search and a section on
// a title's page show nothing until they have something; a page shows
// nothing for 0.4 seconds, then grey blocks, then its content, "nothing here
// yet" or "couldn't load this page".

export function AddonContent({
  contribution,
  values = {},
  place,
  onOpen,
  onAction,
  onGone,
  onCount,
  level = 2,
  cardWidth,
}: {
  contribution: Contribution;
  /** What the place hands over: `words`, `title`, or an open's values. */
  values?: Readonly<Record<string, string>>;
  place: Place;
  onOpen?: OnOpen;
  onAction?: OnAction;
  /** The contribution is no longer there for the person: the page goes back
   *  one step (19.12). */
  onGone?: () => void;
  /** How many cards the place shows now, 0 while it shows none: a group's
   *  count, which the slot says to a screen reader. */
  onCount?: (count: number) => void;
  /** A group's or a section's heading level. */
  level?: 2 | 3;
  /** The cards' width, where the place's posters have another than a row's. */
  cardWidth?: number;
}) {
  const { shown, retry } = useContributionContent(contribution, values, place);
  const gone = shown.shows === 'gone';
  useEffect(() => {
    if (gone) onGone?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);
  const count = cardsShown(shown);
  useEffect(() => {
    onCount?.(count);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  const named = { addonTitle: contribution.addonTitle, title: contribution.title };
  // A page of the addon's own is headed by the addon's name and its title in
  // every state; a page for one thing by the addon's name over it.
  const pageHeading =
    place === 'page' && contribution.template !== 'detail' ? (
      <AddonHeading addonTitle={named.addonTitle} title={named.title} page level={1} />
    ) : null;
  const byline =
    contribution.template === 'detail' && shown.shows !== 'content' && shown.shows !== 'nothing' && shown.shows !== 'gone' ? (
      <p className="mb-3 font-mono text-[0.8125rem] text-chino-muted">{contribution.addonTitle}</p>
    ) : null;

  let body: ReactNode = null;
  switch (shown.shows) {
    case 'nothing':
    case 'gone':
      body = null;
      break;
    case 'blocks':
      body = <AddonBlocks template={contribution.template === 'list' ? 'list' : contribution.template === 'detail' ? 'detail' : 'rows'} />;
      break;
    case 'empty':
      body = <AddonEmpty sentence={shown.sentence} />;
      break;
    case 'failed':
      body = <AddonFailed reason={shown.reason} onRetry={retry} />;
      break;
    case 'content': {
      const content = shown.content;
      switch (content.template) {
        case 'cards':
          body = <CardsTemplate named={named} items={content.items} onOpen={onOpen} level={level} cardWidth={cardWidth} />;
          break;
        case 'facts':
          body = <FactsTemplate named={named} facts={content.facts} level={level} />;
          break;
        case 'rows':
          body = <RowsTemplate rows={content.rows} onOpen={onOpen} />;
          break;
        case 'list':
          body = <ListTemplate items={content.items} onOpen={onOpen} onAction={onAction} />;
          break;
        case 'detail':
          body = <DetailTemplate addonTitle={contribution.addonTitle} detail={content.detail} onOpen={onOpen} onAction={onAction} />;
          break;
      }
    }
  }
  if (place !== 'page') return <>{body}</>;
  return (
    <div>
      {pageHeading}
      {byline}
      {body}
    </div>
  );
}
