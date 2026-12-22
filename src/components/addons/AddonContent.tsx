import { useCallback, useEffect, useMemo, type ReactNode } from 'react';
import type { Contribution } from '../../lib/contributions';
import { cardsShown, type ContentOpen, type Place, type Shown } from '../../lib/contributionContent';
import { openAddress, reachableOpens } from '../../lib/addonPages';
import { toApp } from '../../lib/basepath';
import { useContributionContent } from '../../hooks/useContributionContent';
import { useContributions } from '../../hooks/useContributions';
import { useContributionActions } from '../../hooks/useContributionActions';
import { AddonQuestion, AddonWarning } from './AddonActions';
import { AddonBlocks, AddonEmpty, AddonFailed, AddonHeading, type OnAction, type OnOpen } from './AddonParts';
import { CardsTemplate, DetailTemplate, FactsTemplate, ListTemplate, RowsTemplate } from './AddonTemplates';

// A contribution in its place (docs/chino, addons in the apps, 19.5 and
// 19.12): its content asked for when the place opens, drawn with its
// template, in the state the read is in. A group in search and a section on
// a title's page show nothing until they have something; a page shows
// nothing for 0.4 seconds, then grey blocks, then its content, "nothing here
// yet" or "couldn't load this page".
//
// In the app a card and a row lead where their open says (`navigates`,
// 19.C11): a library title to the app's own title page, a page for one thing
// of the same addon to its page, where the person's list names it; one that
// leads nowhere opens nothing. On a page of the app its actions run
// (`acts`, 19.C12): asked first where the addon declares a question, sent
// while their button rests, then the toast and the content read again, or
// the warning banner where one failed.

export function AddonContent({
  contribution,
  values = {},
  place,
  navigates = false,
  acts = false,
  inFrame = false,
  onOpen: onOpenGiven,
  onAction: onActionGiven,
  onGone,
  onCount,
  level = 2,
  cardWidth,
}: {
  contribution: Contribution;
  /** What the place hands over: `words`, `title`, or an open's values. */
  values?: Readonly<Record<string, string>>;
  place: Place;
  /** A card or a row leads where its open says, in the app (lib/addonPages.ts
   *  openAddress), and one that leads nowhere opens nothing. */
  navigates?: boolean;
  /** A page's actions run, in the app (hooks/useContributionActions.ts). */
  acts?: boolean;
  /** A page inside the app's frame, where a phone's bar names it: its
   *  heading, or the addon's name over a page for one thing, shows from a
   *  computer's size on. */
  inFrame?: boolean;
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
  const { shown: read, retry, reread, told } = useContributionContent(contribution, values, place);
  const actions = useContributionActions(contribution, reread);
  const running = acts && place === 'page';
  const onAction: OnAction | undefined = running ? actions.onAction : onActionGiven;
  const busy = running ? actions.busy : undefined;
  const { contributions } = useContributions();
  const addon = contribution.addon;
  const leads = useCallback((open: ContentOpen) => openAddress(open, addon, contributions), [addon, contributions]);
  // Where it navigates, an open that leads nowhere is taken off its card or
  // its row, which then opens nothing.
  const shown: Shown = useMemo(
    () => (navigates && read.shows === 'content' ? { shows: 'content', content: reachableOpens(read.content, leads) } : read),
    [navigates, read, leads],
  );
  const onOpen: OnOpen | undefined = navigates
    ? (open) => {
        const to = leads(open);
        if (to) window.location.assign(toApp(to));
      }
    : onOpenGiven;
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
  // In the frame a phone's bar names the page in their place.
  const fromComputer = inFrame ? 'hidden md:block' : '';
  const pageHeading =
    place === 'page' && contribution.template !== 'detail' ? (
      <div className={fromComputer}>
        <AddonHeading addonTitle={named.addonTitle} title={named.title} page level={1} />
      </div>
    ) : null;
  const byline =
    contribution.template === 'detail' && shown.shows !== 'content' && shown.shows !== 'nothing' && shown.shows !== 'gone' ? (
      <p className={`mb-3 font-mono text-[0.8125rem] text-chino-muted ${fromComputer}`}>{contribution.addonTitle}</p>
    ) : null;

  // Where an action failed: the banner, under the page's heading, or under
  // the addon's name over a page for one thing.
  const warning = running ? <AddonWarning failure={actions.failure} /> : null;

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
          body = <ListTemplate items={content.items} onOpen={onOpen} onAction={onAction} busy={busy} />;
          break;
        case 'detail':
          body = (
            <DetailTemplate
              addonTitle={contribution.addonTitle}
              detail={content.detail}
              onOpen={onOpen}
              onAction={onAction}
              busy={busy}
              bylineFromComputer={inFrame}
              notice={warning}
            />
          );
          break;
      }
    }
  }
  if (place !== 'page') return <>{body}</>;
  const shownWithin = shown.shows === 'content' && shown.content.template === 'detail';
  return (
    <div>
      {pageHeading}
      {byline}
      {shownWithin ? null : warning}
      {body}
      {/* What a read again changed, told once: a step, an end (19.8). There
          before anything is told, so a screen reader hears it when it comes. */}
      <p role="status" className="sr-only">
        <span key={told.at}>{told.said}</span>
      </p>
      {running && actions.asking ? <AddonQuestion question={actions.asking} returnTo={actions.askedFrom} onCancel={actions.cancel} onConfirm={actions.confirm} /> : null}
    </div>
  );
}
