import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { CalendarDays, ChevronDown, ChevronRight, Trash2 } from 'lucide-react';
import { Dialog } from './Dialog';
import { MarkDayDialog } from './MarkDayDialog';
import { BUTTON_LOOK } from './addons/AddonParts';
import { BUTTON_LG_MD } from '../lib/chromeWords';
import { ROW_IDLE, actionsShown, VIEWING_WORDS, changeViewingDay, deleteViewing, rowAfter, type RowState } from '../lib/viewingChange';
import { ScreenBar } from './chino/ScreenBar';
import { ChinoApp } from './chino/ChinoApp';
import { CouldntLoad } from './CouldntLoad';
import { FadeImage } from './FadeImage';
import { leavePage, markEntry } from './leavePage';
import { useWatchHistoryByMonth, type WatchHistoryEntry } from '../hooks/useWatchHistory';
import {
  HISTORY_KINDS,
  HISTORY_WORDS,
  countHeading,
  currentMonth,
  dayOfMonth,
  expansionFor,
  emptyState,
  isMonthOpen,
  isYearOpen,
  monthHeading,
  toggleMonth,
  toggleYear,
  viewerZone,
  yearGroups,
  type Expansion,
  type HistoryKind,
  type MonthCount,
  type StoredExpansion,
} from '../lib/historyMonths';
import { dayOf } from '../lib/markDay';
import { toApp } from '../lib/basepath';
import { episodeCode } from '../lib/episodeFiles';
import { LOADING_NAME } from '../lib/playerStatus';
import { SCREEN_BAR } from '../lib/phoneFrame';
import { ACTION_FOCUS } from '../lib/titleActions';

// The watch history on a page of its own, at /me/history, opened from the
// avatar's menu as an addon's page is (docs/chino, 16.5.1, change 16.C29):
// inside the frame, a phone's bar with the back arrow in place of its own.
// A collapsible heading per year with its total, in it one per month with its
// count; a month's entries load once it is expanded.

export function WatchHistoryRoute() {
  useLayoutEffect(() => {
    markEntry();
  }, []);
  return (
    <ChinoApp
      page={{
        bar: (
          <ScreenBar onBack={leavePage}>
            <h1 className={SCREEN_BAR.name}>{HISTORY_WORDS.title}</h1>
          </ScreenBar>
        ),
        body: <WatchHistoryBody />,
      }}
    />
  );
}

/**
 * Each entry is one viewing: a title watched twice is listed twice, each with
 * its own day. /me/viewings embeds plain catalogue items, so an episode's show
 * is resolved with follow-up GET /api/v1/items/{parent_id} calls, deduped per
 * show, after a month paints - rows upgrade in place, falling back to the
 * episode's own title meanwhile.
 */
function WatchHistoryBody() {
  const auth = useAuth();
  const [kind, setKind] = useState<HistoryKind>('all');
  // The month now, in the viewer's zone: what the page opens on.
  const [current] = useState(() => currentMonth(new Date(), viewerZone()));
  // What the person expanded or collapsed, with the months it was for: a new
  // start (another choice, a retry of the months) opens as by default.
  const [stored, setStored] = useState<StoredExpansion | null>(null);
  // What is open is worked out in one place, for the hook and for the page.
  const base = useRef<MonthCount[] | null>(null);
  const openFor = useCallback((months: MonthCount[]) => expansionFor(months, stored, current, base.current).open, [stored, current]);
  const history = useWatchHistoryByMonth(kind, openFor);
  base.current = history.base;
  const allMonths = history.months;
  const shown = useMemo(() => (allMonths ? expansionFor(allMonths, stored, current, history.base) : null), [allMonths, stored, current, history.base]);
  const expansion = shown?.expansion ?? null;
  const wanted = useMemo(() => shown?.open ?? [], [shown]);

  const change = (next: Expansion) => {
    if (allMonths) setStored({ for: history.base ?? allMonths, expansion: next });
  };

  const years = useMemo(() => (allMonths ? yearGroups(allMonths) : []), [allMonths]);

  // show id -> show's title, resolved once a month's entries are in. Each
  // show is asked for once; a lookup that failed is not asked again.
  const [seriesTitles, setSeriesTitles] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const shownEntries = useMemo(() => wanted.flatMap((m) => history.entries(m)), [wanted, history.entries]);
  useEffect(() => {
    const parentIds = [
      ...new Set(shownEntries.filter((it) => it.type === 'episode' && it.parent_id).map((it) => it.parent_id as string)),
    ].filter((pid) => !asked.current.has(pid));
    if (!parentIds.length) return;
    parentIds.forEach((pid) => asked.current.add(pid));
    const token = auth.user?.access_token ?? '';
    void Promise.all(
      parentIds.map((pid) =>
        fetch(`/api/v1/items/${encodeURIComponent(pid)}`, { headers: { Authorization: `Bearer ${token}` } })
          .then((r) => (r.ok ? (r.json() as Promise<{ title?: string }>) : null))
          .then((j) => (j?.title ? ([pid, j.title] as const) : null))
          .catch(() => null),
      ),
    ).then((pairs) => {
      if (!alive.current) return;
      const map: Record<string, string> = {};
      for (const p of pairs) if (p) map[p[0]] = p[1];
      setSeriesTitles((prev) => ({ ...prev, ...map }));
    });
    // Bearer read once at fetch time; a silent renewal needs no re-resolve.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownEntries]);

  const empty = allMonths ? emptyState(kind, allMonths) : null;

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-6 text-chino-text">
      <h1 className="hidden md:block text-2xl font-semibold mb-4">{HISTORY_WORDS.title}</h1>
      <HistoryChoice value={kind} onChange={setKind} />
      {allMonths === null && history.error ? (
        <CouldntLoad title={HISTORY_WORDS.failed} error={history.error} onRetry={history.retry} />
      ) : allMonths === null || expansion === null ? (
        <HistorySkeleton />
      ) : empty === 'nothing-watched' ? (
        <div>
          <p className="font-mono text-lg font-semibold text-chino-fg">{HISTORY_WORDS.empty}</p>
          <p className="mt-1 text-chino-muted">{HISTORY_WORDS.emptyHint}</p>
        </div>
      ) : empty === 'no-match' ? (
        <p className="font-mono text-lg font-semibold text-chino-fg">{HISTORY_WORDS.noMatch}</p>
      ) : (
        years.map((y) => {
          const yearOpen = isYearOpen(expansion, y.year);
          return (
            <section key={y.year} className="mb-4">
              <h2>
                <button
                  type="button"
                  aria-expanded={yearOpen}
                  aria-controls={`history-year-${y.year}`}
                  onClick={() => change(toggleYear(expansion, y.year))}
                  className={`w-full min-h-[3rem] px-3 flex items-center gap-2 text-left text-lg font-semibold text-chino-fg bg-chino-surface border border-chino-border-2 hover:bg-chino-surface-2 ${ACTION_FOCUS}`}
                >
                  {yearOpen ? <ChevronDown className="w-5 h-5 shrink-0" aria-hidden /> : <ChevronRight className="w-5 h-5 shrink-0" aria-hidden />}
                  {countHeading(y.year, y.count)}
                </button>
              </h2>
              <div id={`history-year-${y.year}`} hidden={!yearOpen}>
                {yearOpen
                  ? y.months.map((m) => {
                      const open = isMonthOpen(expansion, m.month);
                      const failure = history.failure(m.month);
                      const rows = history.entries(m.month);
                      return (
                        <div key={m.month}>
                          <h3>
                            <button
                              type="button"
                              aria-expanded={open}
                              aria-controls={`history-month-${m.month}`}
                              onClick={() => change(toggleMonth(expansion, m.month))}
                              className={`w-full min-h-[2.75rem] px-3 flex items-center gap-2 text-left text-sm text-chino-text bg-chino-surface-2 hover:text-chino-fg ${ACTION_FOCUS}`}
                            >
                              {open ? <ChevronDown className="w-4 h-4 shrink-0" aria-hidden /> : <ChevronRight className="w-4 h-4 shrink-0" aria-hidden />}
                              {countHeading(monthHeading(m.month), m.count)}
                            </button>
                          </h3>
                          <div id={`history-month-${m.month}`} hidden={!open}>
                            {open ? (
                              <>
                                {rows.length > 0 ? (
                                  <ul className="bg-chino-surface border-x border-b border-chino-border-2 divide-y divide-chino-border-2">
                                    {rows.map((it, i) => (
                                      <li key={it.viewing_id ?? `${it.id}|${it.watched_at ?? ''}|${i}`}>
                                        <HistoryRow
                                          entry={it}
                                          onChanged={history.reload}
                                          seriesTitle={it.parent_id ? seriesTitles[it.parent_id] : undefined}
                                        />
                                      </li>
                                    ))}
                                  </ul>
                                ) : null}
                                {failure ? (
                                  <CouldntLoad
                                    title={HISTORY_WORDS.monthFailed}
                                    error={failure}
                                    onRetry={() => history.retryMonth(m.month)}
                                    level={3}
                                  />
                                ) : history.loading(m.month) ? (
                                  <HistorySkeleton rows={Math.min(3, m.count - rows.length)} />
                                ) : null}
                              </>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  : null}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}

/** Grey rows in the shape of the history (16.8) while it loads. */
function HistorySkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" className="bg-chino-surface border border-chino-border-2 divide-y divide-chino-border-2">
      <span className="sr-only">{LOADING_NAME}</span>
      {Array.from({ length: Math.max(1, rows) }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2 animate-pulse" aria-hidden>
          <div className="shrink-0 w-11 h-11 bg-chino-surface-2" />
          <div className="h-14 aspect-[2/3] bg-chino-surface-2 shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/2 bg-chino-surface-2" />
            <div className="h-3 w-1/4 bg-chino-surface-2" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * One entry: the day of the month in a boxed square, the poster (16:9 still
 * for episodes, 2:3 poster otherwise), the title with its year (an episode:
 * the show, then code and name). The whole entry opens the title page.
 */
const dayOfToday = () => dayOf(new Date(), viewerZone());

function HistoryRow({ entry, seriesTitle, onChanged }: { entry: WatchHistoryEntry; seriesTitle?: string; onChanged: () => void }) {
  const auth = useAuth();
  const [row, setRow] = useState<RowState>(ROW_IDLE);
  const [asking, setAsking] = useState<'day' | 'delete' | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const viewingId = entry.viewing_id;
  const token = auth.user?.access_token ?? '';

  // Sends the change; a later day stays under the day control, anything else
  // closes the question and either reloads the history or says why not.
  const run = async (action: 'change' | 'delete', send: () => ReturnType<typeof deleteViewing>) => {
    setRow({ busy: true, failure: null });
    const outcome = await send();
    if (outcome === 'future') {
      setRow(ROW_IDLE);
      return outcome;
    }
    const next = rowAfter(action, outcome);
    setRow(next.row);
    if (next.reload) onChanged();
    return outcome;
  };

  const isEpisode = entry.type === 'episode';
  const epLabel = !isEpisode
    ? ''
    : entry.season_number != null && entry.episode_number != null
      ? episodeCode(entry.season_number, entry.episode_number, entry.episodeEnd)
      : [
          entry.season_number != null ? `S${String(entry.season_number).padStart(2, '0')}` : '',
          entry.episode_number != null ? `E${String(entry.episode_number).padStart(2, '0')}` : '',
        ].join('');
  const day = dayOfMonth(entry.watched_at);
  const thumb = isEpisode ? entry.backdrop_url || entry.poster_url : entry.poster_url || entry.backdrop_url;

  const open = (which: 'day' | 'delete') => (e: { currentTarget: HTMLElement }) => {
    returnTo.current = e.currentTarget;
    setAsking(which);
  };
  const actionLook = `shrink-0 w-11 h-11 flex items-center justify-center text-chino-muted hover:text-chino-fg disabled:opacity-50 ${ACTION_FOCUS}`;

  return (
    <div>
    <div className="flex items-center hover:bg-chino-surface-2 transition-colors">
    <a
      href={toApp(`/i/${encodeURIComponent(entry.id)}`)}
      className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-chino-cyan"
    >
      <div className="shrink-0 w-11 h-11 flex items-center justify-center border border-chino-border-2 text-lg tabular-nums text-chino-fg">
        {day !== null ? day : null}
      </div>
      <div className={`relative h-14 ${isEpisode ? 'aspect-video' : 'aspect-[2/3]'} overflow-hidden bg-chino-bg shrink-0`}>
        <FadeImage
          src={thumb}
          alt=""
          fallbackTitle={isEpisode ? seriesTitle || entry.title : entry.title}
          className="w-full h-full object-cover"
          loading="lazy"
          // A backdrop that 404s retries with the poster; with none, FadeImage
          // draws the design system's artwork placeholder.
          onError={(e) => {
            const img = e.currentTarget;
            if (isEpisode && entry.poster_url && img.src !== entry.poster_url) img.src = entry.poster_url;
          }}
        />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-chino-fg break-words">
          {isEpisode ? seriesTitle || entry.title : entry.title}
          {!isEpisode && entry.year ? <span className="ml-1.5 font-normal text-chino-muted">{entry.year}</span> : null}
        </div>
        {isEpisode ? (
          <div className="text-xs truncate mt-0.5">
            {epLabel ? (
              <>
                <span className="text-chino-accent">{epLabel}</span>
                <span className="text-chino-muted"> · </span>
              </>
            ) : null}
            <span className="text-chino-muted">{entry.title}</span>
          </div>
        ) : null}
      </div>
    </a>
    {actionsShown(viewingId) ? (
      <>
        <button
          type="button"
          aria-label={VIEWING_WORDS.changeDay}
          title={VIEWING_WORDS.changeDay}
          disabled={row.busy}
          aria-busy={row.busy || undefined}
          onClick={open('day')}
          className={actionLook}
        >
          <CalendarDays className="w-5 h-5" aria-hidden />
        </button>
        <button
          type="button"
          aria-label={VIEWING_WORDS.delete}
          title={VIEWING_WORDS.delete}
          disabled={row.busy}
          aria-busy={row.busy || undefined}
          onClick={open('delete')}
          className={`${actionLook} mr-1`}
        >
          <Trash2 className="w-5 h-5" aria-hidden />
        </button>
      </>
    ) : null}
    </div>
    {row.failure ? (
      <p role="alert" className="m-0 px-3 pb-2 text-sm text-chino-fg">
        {row.failure}
      </p>
    ) : null}
    {asking === 'day' && viewingId !== undefined ? (
      <MarkDayDialog
        confirmLabel={VIEWING_WORDS.changeDay}
        returnTo={returnTo.current}
        onClose={() => setAsking(null)}
        mark={async (day) => {
          if (!day) day = dayOfToday();
          const outcome = await run('change', () => changeViewingDay(fetch, token, viewingId, day, viewerZone()));
          return outcome === 'future' ? 'future' : 'marked';
        }}
      />
    ) : null}
    {asking === 'delete' && viewingId !== undefined ? (
      <Dialog
        title={VIEWING_WORDS.question}
        returnTo={returnTo.current}
        onCancel={() => setAsking(null)}
        footer={
          <>
            <button type="button" onClick={() => setAsking(null)} className={`${BUTTON_LG_MD} ${BUTTON_LOOK.quiet}`}>
              {VIEWING_WORDS.cancel}
            </button>
            <button
              type="button"
              onClick={() => {
                setAsking(null);
                void run('delete', () => deleteViewing(fetch, token, viewingId));
              }}
              className={`${BUTTON_LG_MD} ${BUTTON_LOOK.danger}`}
            >
              {VIEWING_WORDS.delete}
            </button>
          </>
        }
      >
        <p className="m-0 text-[0.9375rem] text-chino-text">{VIEWING_WORDS.hint}</p>
      </Dialog>
    ) : null}
    </div>
  );
}

/** The choice above the history: all, movies, shows. */
function HistoryChoice({ value, onChange }: { value: HistoryKind; onChange: (k: HistoryKind) => void }) {
  return (
    <div role="group" aria-label={HISTORY_WORDS.title} className="flex items-center gap-2 mb-6">
      {HISTORY_KINDS.map((k) => (
        <button
          key={k.value}
          type="button"
          aria-pressed={value === k.value}
          onClick={() => onChange(k.value)}
          className={`shrink-0 px-3 py-1 text-xs font-mono border transition-colors ${ACTION_FOCUS} ${
            value === k.value
              ? 'bg-chino-accent border-chino-accent text-chino-bg'
              : 'bg-chino-surface border-chino-border text-chino-text hover:bg-chino-surface-2'
          }`}
        >
          {k.label}
        </button>
      ))}
    </div>
  );
}
