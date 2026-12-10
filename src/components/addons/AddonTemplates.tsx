import { useId, type ReactNode } from 'react';
import { ROW_HEADING } from '../MediaRow';
import { agoText, dayText, type Card, type CardRow, type Detail, type Fact, type ListItem } from '../../lib/contributionContent';
import { rowKeys } from '../../lib/contributionActions';
import {
  AddonActionButton,
  AddonActionMenu,
  AddonCardLine,
  AddonHeading,
  AddonPicture,
  AddonStatus,
  type Busy,
  type OnAction,
  type OnOpen,
} from './AddonParts';

// The five templates an app draws an addon's content with (docs/chino,
// addons in the apps, 19.6), at a computer's and a phone's size: cards,
// facts, rows, list and detail. Each draws what its content holds and
// nothing it wasn't given a field for. Where a card or a row leads, and what
// an action does, are the slot's: the templates hand them on.

/** The person's language, for the days and times a template writes. */
function personsLocale(): string | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator.languages?.[0] ?? navigator.language;
}

/** Who a heading is: the addon's name, as the portal has it for its app, and
 *  the contribution's title. */
export interface Named {
  addonTitle: string;
  title: string;
}

/** `cards`: one line of up to 20 cards, scrolling sideways, under the
 *  heading that names the addon - a group in search, a section on a title's
 *  page. `cardWidth` is the width of the library's posters where the place
 *  lays them out otherwise than a row. */
export function CardsTemplate({
  named,
  items,
  onOpen,
  level = 2,
  cardWidth,
}: {
  named: Named;
  items: readonly Card[];
  onOpen?: OnOpen;
  level?: 2 | 3;
  cardWidth?: number;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mb-8">
      <AddonHeading id={id} addonTitle={named.addonTitle} title={named.title} level={level} />
      <AddonCardLine items={items} onOpen={onOpen} label={`${named.addonTitle} · ${named.title}`} cardWidth={cardWidth} />
    </section>
  );
}

/** A fact's value: its text, or its time as a day in the person's language. */
function factValue(fact: Fact, now: number): string {
  return fact.text || dayText(fact.time, now, personsLocale());
}

/** `facts`: lines of a label and a value under it - side by side on a
 *  computer, one under the other on a phone. Facts take no focus. */
export function FactsTemplate({ named, facts, level = 2, now = Date.now() }: { named: Named; facts: readonly Fact[]; level?: 2 | 3; now?: number }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mb-8">
      <AddonHeading id={id} addonTitle={named.addonTitle} title={named.title} level={level} />
      <dl className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:gap-x-12 sm:gap-y-4">
        {facts.map((fact, i) => (
          <div key={i} className="min-w-0">
            <dt className="text-[0.8125rem] text-chino-muted">{fact.label}</dt>
            <dd className="mt-1 text-sm text-chino-fg break-words">
              {fact.time && !fact.text ? <time dateTime={fact.time}>{factValue(fact, now)}</time> : factValue(fact, now)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** A titled row of cards: a page's row, a section of a page for one thing. */
function TitledRow({ row, onOpen }: { row: CardRow; onOpen?: OnOpen }) {
  const id = useId();
  return (
    <section aria-labelledby={row.title ? id : undefined} className="mb-8">
      {row.title ? (
        <h2 id={id} className={`${ROW_HEADING} mb-4 break-words`}>
          {row.title}
        </h2>
      ) : null}
      <AddonCardLine items={row.items} onOpen={onOpen} label={row.title || undefined} />
    </section>
  );
}

/** `rows`: several rows of cards, each with its title, up to six of up to
 *  20 cards each, each row scrolling sideways by itself. */
export function RowsTemplate({ rows, onOpen }: { rows: readonly CardRow[]; onOpen?: OnOpen }) {
  return (
    <div>
      {rows.map((row, i) => (
        <TitledRow key={i} row={row} onOpen={onOpen} />
      ))}
    </div>
  );
}

/** A list's row: its picture, its title, its line and a note under them;
 *  its status and how long ago - beside them on a computer, under them on a
 *  phone - and its menu. The row opens what it leads to, named by its title
 *  and described by the rest. */
function ListRow({ item, onOpen, onAction, busy, now }: { item: ListItem; onOpen?: OnOpen; onAction?: OnAction; busy?: Busy; now: number }) {
  const id = useId();
  const ago = item.time ? agoText(item.time, now, personsLocale()) : '';
  const when = ago ? (
    <time dateTime={item.time} className="font-mono text-xs text-chino-dim whitespace-nowrap">
      {ago}
    </time>
  ) : null;
  const status = item.status ? <AddonStatus status={item.status} /> : null;
  const body = (
    <>
      <span className="block shrink-0 w-10 h-[3.75rem] md:w-12 md:h-[4.5rem] overflow-hidden">
        <AddonPicture src={item.picture} title={item.title} />
      </span>
      <span className="flex-1 min-w-0 block">
        <span id={`${id}-title`} className="block text-[0.9375rem] font-medium text-chino-fg truncate">
          {item.title}
        </span>
        {item.line ? (
          <span id={`${id}-line`} className="block mt-0.5 font-mono text-xs text-chino-dim truncate">
            {item.line}
          </span>
        ) : null}
        {item.note ? (
          <span id={`${id}-note`} className="block mt-1 text-[0.8125rem] text-chino-muted line-clamp-2 md:line-clamp-1">
            {item.note}
          </span>
        ) : null}
        {status || when ? (
          <span className="flex md:hidden items-center gap-3 mt-2 min-w-0">
            {status}
            {when}
          </span>
        ) : null}
      </span>
      {status || when ? (
        <span id={`${id}-state`} className="hidden md:flex items-center gap-6 shrink-0 max-w-[40%]">
          {status}
          <span className="w-14 text-right">{when}</span>
        </span>
      ) : null}
    </>
  );
  const open = item.open;
  const look = 'flex-1 min-w-0 flex items-start md:items-center gap-4 py-3 min-h-16 md:min-h-14 text-left';
  // The status and the time once, from their computer's place, at any size.
  const described =
    [item.line ? `${id}-line` : '', item.note ? `${id}-note` : '', status || when ? `${id}-state` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <li className="flex items-start md:items-center gap-1 border-b border-chino-border">
      {open && onOpen ? (
        <button
          type="button"
          onClick={() => onOpen(open)}
          aria-labelledby={`${id}-title`}
          aria-describedby={described}
          className={`${look} hover:bg-chino-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-chino-cyan`}
        >
          {body}
        </button>
      ) : (
        <div className={look}>{body}</div>
      )}
      {item.actions.length > 0 ? (
        <span className="pt-2 md:pt-0">
          <AddonActionMenu title={item.title} actions={item.actions} onAction={onAction} busy={!!busy && item.actions.some(busy)} />
        </span>
      ) : (
        <span className="w-12 shrink-0" aria-hidden />
      )}
    </li>
  );
}

/** `list`: rows of one thing each, up to 50. */
export function ListTemplate({
  items,
  onOpen,
  onAction,
  busy,
  now = Date.now(),
}: {
  items: readonly ListItem[];
  onOpen?: OnOpen;
  onAction?: OnAction;
  /** Whether an action is sent now: its row's menu rests. */
  busy?: Busy;
  now?: number;
}) {
  // Each row keeps its key while rows before it come and go, so a row let
  // go of takes its own menu with it (rowKeys).
  const keys = rowKeys(items);
  return (
    <ul className="border-t border-chino-border max-w-5xl">
      {items.map((item, i) => (
        <ListRow key={keys[i]} item={item} onOpen={onOpen} onAction={onAction} busy={busy} now={now} />
      ))}
    </ul>
  );
}

/**
 * `detail`: a page for one thing - the addon's name over it, a picture at a
 * poster's size, the title, the facts in one line with dots between them,
 * the text, the status and up to three actions; then up to four sections of
 * cards. What the addon doesn't give is left out.
 */
export function DetailTemplate({
  addonTitle,
  detail,
  onOpen,
  onAction,
  busy,
  now = Date.now(),
  bylineFromComputer = false,
  notice = null,
}: {
  addonTitle: string;
  detail: Detail;
  onOpen?: OnOpen;
  onAction?: OnAction;
  /** Whether an action is sent now: its button rests. */
  busy?: Busy;
  now?: number;
  /** The addon's name over the page from a computer's size on: in the
   *  app's frame a phone's bar names it. */
  bylineFromComputer?: boolean;
  /** What stands under the addon's name: the banner of an action that
   *  failed. */
  notice?: ReactNode;
}) {
  const facts = detail.facts.map((f) => ({ label: f.label, value: factValue(f, now) }));
  return (
    <article>
      <p className={`mb-3 font-mono text-[0.8125rem] text-chino-muted ${bylineFromComputer ? 'hidden md:block' : ''}`}>{addonTitle}</p>
      {notice}
      <div className="grid grid-cols-[6rem_minmax(0,1fr)] md:grid-cols-[200px_minmax(0,1fr)] md:grid-rows-[auto_1fr] gap-x-4 md:gap-x-8 gap-y-4">
        <div className="md:row-span-2 aspect-[2/3] overflow-hidden">
          <AddonPicture src={detail.picture} title={detail.title} />
        </div>
        <div className="self-end md:self-start min-w-0">
          {detail.title ? (
            <h1 className="font-mono text-2xl md:text-5xl font-semibold text-chino-fg break-words">{detail.title}</h1>
          ) : null}
          {facts.length > 0 ? (
            <p className="mt-2 md:mt-4 font-mono text-sm text-chino-text break-words">
              {facts.map((f, i) => (
                <span key={i}>
                  {i > 0 ? <span aria-hidden> · </span> : null}
                  <span className="sr-only">{f.label}: </span>
                  {f.value}
                  {i < facts.length - 1 ? <span className="sr-only">, </span> : null}
                </span>
              ))}
            </p>
          ) : null}
        </div>
        <div className="col-span-2 md:col-span-1 md:col-start-2 min-w-0">
          {detail.text ? <p className="max-w-3xl text-[0.9375rem] leading-relaxed text-chino-text break-words">{detail.text}</p> : null}
          {detail.status ? (
            <div className="mt-4 flex">
              <AddonStatus status={detail.status} />
            </div>
          ) : null}
          {detail.actions.length > 0 ? (
            <div className="mt-5 flex flex-col md:flex-row gap-3">
              {detail.actions.map((a, i) => (
                <AddonActionButton key={a.key} action={a} first={i === 0} onAction={onAction} busy={!!busy && busy(a)} />
              ))}
            </div>
          ) : null}
        </div>
      </div>
      {detail.sections.length > 0 ? (
        <div className="mt-10">
          {detail.sections.map((row, i) => (
            <TitledRow key={i} row={row} onOpen={onOpen} />
          ))}
        </div>
      ) : null}
    </article>
  );
}
