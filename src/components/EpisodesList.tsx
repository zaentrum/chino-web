import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import type { useChosenStart } from '../hooks/useChosenStart';
import type { Season } from '../hooks/useSeriesEpisodes';
import { useShownMark, useWatchedToggle } from '../hooks/useWatchedToggle';
import { toApp } from '../lib/basepath';
import { entryIds, episodeCode, fileEntries, type FileEntry } from '../lib/episodeFiles';
import { ACTION_GAP } from '../lib/titleActions';
import { FadeImage } from './FadeImage';
import { AddToListControl, WatchedToggle } from './TitleActions';
import { WrongMenu } from './WrongMenu';
import { WatchedDays } from './WatchedDays';
import { allAccountsTimes, watchedTimes, type Watched } from '../lib/viewings';

// Saved playback position for one episode, cross-referenced by the
// caller from the continue-watching feed (the episodes payload itself
// carries no per-user progress).
export interface EpisodeProgress {
  position_sec: number;
  duration_sec: number;
}

interface EpisodesListProps {
  seasons: Season[];
  // When set (deep-link /i/<seriesId>?ep=<episodeId>), open the season
  // that contains this episode, scroll it into view, and highlight it.
  focusEpisodeId?: string;
  // episodeId -> in-progress resume state; rows present here render a
  // progress bar + "Resume · Xm left" line. Absent/undefined = no
  // resume affordance (row click still plays from the top / auto-
  // resumes server-side as before).
  progressById?: Record<string, EpisodeProgress>;
  // episodeId -> how many times it was watched, and when (6.C27).
  viewingsById?: Record<string, Watched>;
  // episodeId -> how many times all accounts watched it (6.C29).
  allAccountsById?: Record<string, number>;
  // A device is chosen: an episode starts there (14.C24).
  elsewhere?: ReturnType<typeof useChosenStart>;
}

/**
 * Series detail page's episodes section. Each season is an accordion with
 * a stills strip; episodes are clickable rows that jump straight to the
 * player. Defaults to season 1 open; subsequent seasons toggle on click
 * so a 30-episode series doesn't render a huge wall of HTML.
 *
 * The file is the truth: a file that holds several episodes is one thing to
 * play, so it is one entry - a box around the episodes it holds, named for
 * them (S03E18–21), as long as the file is, played, resumed and marked as
 * one. The episodes are listed inside it by number and title, and none of
 * them plays on its own: the file says nowhere where one ends.
 */
export function EpisodesList({ seasons, focusEpisodeId, progressById, viewingsById, allAccountsById, elsewhere }: EpisodesListProps) {
  // Episodes that have no SxxEyy coordinates land in season 0; hide that
  // accordion unless it's the only one, since the rest are usually
  // already covered by named seasons.
  const visible = seasons.filter((s) => s.season > 0 || seasons.length === 1);

  // The season that holds the focused episode, if any — it drives the
  // default-open season so a deep-linked episode is revealed on load.
  const focusSeason = focusEpisodeId
    ? visible.find((s) => s.episodes.some((e) => e.id === focusEpisodeId))?.season
    : undefined;

  // Which accordions start open. seasons load ASYNC (useSeriesEpisodes), so the
  // first mount usually has an empty list — a useState *initializer* would lock
  // in "nothing open" forever and the season never reveals (the deep-linked
  // episode's season stays collapsed, so its row never mounts and never
  // scrolls). Instead seed once, in an effect, as soon as the seasons arrive:
  // the focused episode's season on a deep-link (?ep=), else the first season.
  // seeded guards against re-clobbering the user's later manual toggles.
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !visible.length) return;
    seeded.current = true;
    const next: Record<number, boolean> = {};
    visible.forEach((s, i) => {
      next[s.season] = focusSeason != null ? s.season === focusSeason : i === 0;
    });
    setOpen(next);
  }, [visible.length, focusSeason]);

  if (!visible.length) return null;

  return (
    <div className="mt-10">
      <h2 className="text-2xl font-semibold mb-4 text-white">Episodes</h2>
      <div className="space-y-3">
        {visible.map((s) => (
          <SeasonAccordion
            key={s.season}
            season={s}
            open={!!open[s.season]}
            onToggle={() => setOpen((m) => ({ ...m, [s.season]: !m[s.season] }))}
            focusEpisodeId={focusEpisodeId}
            progressById={progressById}
            viewingsById={viewingsById}
            allAccountsById={allAccountsById}
            elsewhere={elsewhere}
          />
        ))}
      </div>
    </div>
  );
}

function SeasonAccordion({
  season,
  open,
  onToggle,
  focusEpisodeId,
  progressById,
  viewingsById,
  allAccountsById,
  elsewhere,
}: {
  season: Season;
  open: boolean;
  onToggle: () => void;
  focusEpisodeId?: string;
  progressById?: Record<string, EpisodeProgress>;
  viewingsById?: Record<string, Watched>;
  allAccountsById?: Record<string, number>;
  elsewhere?: EpisodesListProps['elsewhere'];
}) {
  // No overflow-hidden here: corners are square (theme maps rounded-* to
  // 0) so it clipped nothing visible, but it DID clip a row's
  // add-to-list popover past the accordion's bottom edge.
  return (
    <div className="rounded-lg bg-chino-surface border border-chino-border-2">
      <button
        onClick={onToggle}
        className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-chino-surface-2 transition-colors"
      >
        <span className="text-white font-medium">
          Season {season.season} <span className="text-chino-muted text-sm ml-2">{season.episodes.length} episodes</span>
        </span>
        {open ? (
          <ChevronDown className="w-5 h-5 text-chino-muted" />
        ) : (
          <ChevronRight className="w-5 h-5 text-chino-muted" />
        )}
      </button>
      {open ? (
        <div className="divide-y divide-chino-border-2">
          {fileEntries(season.episodes).map((entry) => {
            const ids = entryIds(entry);
            const resumeId = ids.find((id) => progressById?.[id]);
            // All accounts' number of the file (6.C29): the highest of the
            // episodes it holds, so never under this account's own.
            const totals = ids.flatMap((id) => allAccountsById?.[id] ?? []);
            return (
              <EpisodeRow
                key={entry.episode.id}
                entry={entry}
                seasonNum={season.season}
                focused={!!focusEpisodeId && ids.includes(focusEpisodeId)}
                progress={resumeId ? progressById?.[resumeId] : undefined}
                // The file's, as its mark is: of the first episode it holds
                // that has viewings.
                viewings={viewingsById?.[ids.find((id) => (viewingsById[id]?.count ?? 0) > 0) ?? entry.episode.id]}
                allAccounts={totals.length ? Math.max(...totals) : undefined}
                elsewhere={elsewhere}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function EpisodeRow({
  entry,
  seasonNum,
  focused,
  progress,
  viewings,
  allAccounts,
  elsewhere,
}: {
  // The file's entry: its holder is the episode played, marked and listed;
  // the other episodes it holds add their numbers and titles to the row.
  entry: FileEntry<Season['episodes'][number]>;
  seasonNum: number;
  focused?: boolean;
  progress?: EpisodeProgress;
  viewings?: Watched;
  allAccounts?: number;
  elsewhere?: EpisodesListProps['elsewhere'];
}) {
  // Deep-link focus: scroll the row into the viewport centre once mounted. The
  // row only exists after its season auto-expands, so defer one frame (rAF) to
  // let the just-expanded accordion + hero settle before measuring — a bare
  // scrollIntoView can fire mid-layout and land short.
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focused) return;
    const id = requestAnimationFrame(() => {
      rowRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(id);
  }, [focused]);

  const ep = entry.episode;
  // The episodes the file holds; several make the entry a box around them.
  const held = [ep, ...entry.covered];
  const several = held.length > 1;
  // The entry's runtime is the file's: its measured length where chino-api
  // says it, else what its episodes' own runtimes come to.
  const durationMs =
    (several && ep.file_duration_ms) || held.reduce((ms, e) => ms + (e.duration_ms ?? 0), 0);
  const runtimeMin = durationMs ? Math.round(durationMs / 60_000) : 0;
  const epLabel = episodeCode(seasonNum, entry.first, entry.last);
  // Each episode the file holds has a title of its own: all of them, once
  // (the play button's name; the box lists them one under the other).
  const rowTitle = [...new Set(held.map((e) => e.title).filter(Boolean))].join(several ? ', ' : ' / ');
  // Watched is the file's: chino-api marks every episode it holds together.
  const watchedAt = ep.watched_at || entry.covered.find((e) => e.watched_at)?.watched_at;

  // Seed from the catalogue stamp; flip locally on toggle so the row
  // reflects the user's click at once. A fresh read of the episodes (after
  // any mark, the show's too: 6.C28) says it again, and the flip is dropped.
  const toggleWatched = useWatchedToggle();
  const { shown, press } = useShownMark(ep.id, ep);
  // The list picker open lifts the actions line over the rows below it.
  const [pickerOpen, setPickerOpen] = useState(false);
  useEffect(() => {
    setPickerOpen(false);
  }, [ep.id]);
  const watched = shown ?? !!watchedAt;

  // Resume state (from the continue-watching feed via progressById).
  // duration_sec can be 0 on rows that never recorded one — fall back
  // to the catalogue runtime so the bar / remaining still render.
  const durSec =
    progress && progress.duration_sec > 0
      ? progress.duration_sec
      : durationMs / 1000;
  const progressPct =
    progress && durSec > 0 ? Math.min(100, (progress.position_sec / durSec) * 100) : 0;
  // CEIL per the cross-client resume spec: 30 s left reads "1m left",
  // 61 s reads "2m left" — never under-report the remainder.
  const remainingMin =
    progress && durSec > 0 ? Math.max(1, Math.ceil((durSec - progress.position_sec) / 60)) : null;

  const open = () => {
    const positionSec = progress && Math.floor(progress.position_sec);
    if (elsewhere?.press(ep.id, { itemId: ep.id, title: ep.title, code: epLabel, positionSec, over: false })) return;
    window.location.assign(toApp(`/player/${encodeURIComponent(ep.id)}`));
  };

  // The row itself is not interactive: it holds its buttons side by side
  // and none inside another. Playing is the button around the episode's
  // code and title, stretched over the whole row by its ::after (so a tap
  // anywhere on the row still plays); the row's actions line sits above
  // that layer (z-10), the open picker above the rows below it. Nothing is
  // drawn over the still (docs/chino, title actions: nothing on artwork):
  // watched and add to list are in the actions line, at the title page's
  // 48 px, as one look everywhere.
  const row = (
    <div
      ref={rowRef}
      // A row lit by the pointer or the focus goes darker, to bg-2: lit to
      // surface-2 it took the colour of its actions line's off buttons,
      // and they went into it.
      className={`relative grid grid-cols-[8rem_minmax(0,1fr)] sm:flex items-stretch gap-x-4 text-left hover:bg-chino-bg-2 focus-within:bg-chino-bg-2 transition-colors group ${
        several ? 'px-3 py-3 border border-chino-accent/50 bg-chino-bg/60' : 'w-full px-4 py-3'
      } ${focused ? 'bg-chino-bg-2 outline outline-2 -outline-offset-2 outline-chino-cyan' : ''}`}
    >
      {/* The still (160 px, 128 on a phone, as the app's row) keeps its
          16:9 at the row's top where the text beside it is the taller (a
          title on two lines): stretched to it, it was cropped. */}
      <div className="relative w-32 sm:w-40 aspect-video self-start rounded bg-chino-bg shrink-0 overflow-hidden">
        <FadeImage
          src={ep.backdrop_url || ep.poster_url}
          alt=""
          fallbackTitle={ep.title}
          className="w-full h-full object-cover"
          loading="lazy"
          // If the backdrop endpoint 404s (artwork stored only as
          // poster from older enrichment runs), retry with poster_url
          // so the row still gets an image. When that also fails (or no
          // poster exists), FadeImage renders the DS artwork placeholder.
          onError={(e) => {
            const img = e.currentTarget;
            if (ep.poster_url && img.src !== ep.poster_url) img.src = ep.poster_url;
          }}
        />

        {/* In-progress state cross-referenced from the continue-watching
            feed — thin accent bar across the thumbnail bottom, same as
            the home CW cards. */}
        {progressPct > 0 ? (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-chino-border">
            <div className="h-full bg-chino-accent" style={{ width: `${progressPct}%` }} />
          </div>
        ) : null}
      </div>
      {/* On a phone held upright the column is no box of its own: the text
          stands beside the still and the actions line under both, across the
          row (docs/chino, the episode row on a phone). */}
      <div className="contents sm:block sm:flex-1 sm:min-w-0">
      <div className="min-w-0">
        <div className="flex items-baseline gap-3">
          {/* Not positioned itself, so its ::after (absolute, inset-0)
              covers the row, the nearest positioned ancestor. Its name is
              "Play S01E01 <title>" (S03E18–19 for a file of two).
              On a phone, as the app's row: the number with the runtime at
              the trailing edge, then the title with the column to itself,
              on up to two lines - beside the still, one line for all three
              left the title a word ("S03E11 The … 24m"). From sm, the one
              line as before. The runtime is drawn inside the button there
              (hidden from its name) and read from the one after it. */}
          <button
            type="button"
            onClick={open}
            aria-current={focused ? 'true' : undefined}
            className="min-w-0 w-full sm:w-auto flex flex-wrap sm:flex-nowrap items-baseline gap-x-3 text-left chino-focus-cover after:absolute after:inset-0"
          >
            <span className="sr-only">Play </span>
            <span className="text-chino-accent text-sm font-medium shrink-0">{epLabel}</span>{' '}
            {elsewhere?.busy === ep.id && <Loader2 aria-hidden className="w-4 h-4 shrink-0 self-center animate-spin" />}
            {runtimeMin ? (
              <span aria-hidden="true" className="sm:hidden text-chino-muted text-xs ml-auto shrink-0">
                {runtimeMin}m
              </span>
            ) : null}
            {several ? (
              // The box lists its episodes under this line; the button's
              // name carries their titles.
              <span className="sr-only">{rowTitle}</span>
            ) : (
              <span
                className={`font-medium basis-full sm:basis-auto line-clamp-2 sm:line-clamp-none sm:truncate ${
                  watched ? 'text-chino-muted' : 'text-white'
                }`}
              >
                {rowTitle}
              </span>
            )}
          </button>
          {runtimeMin ? (
            <span className="sr-only sm:not-sr-only text-chino-muted text-xs sm:ml-auto shrink-0">{runtimeMin}m</span>
          ) : null}
        </div>
        {several ? (
          // What the box is: so many episodes in one file, each by its
          // number and title. They are text, not controls - the file plays.
          <>
            <div className="text-chino-muted text-xs mt-0.5">{held.length} episodes · one file</div>
            <ol className="mt-1.5 space-y-0.5">
              {held.map((e) => (
                <li key={e.id} className="flex items-baseline gap-2 min-w-0">
                  <span className="text-chino-muted text-xs tabular-nums w-5 shrink-0 text-right">
                    {e.episode_number}
                  </span>
                  {/* Two lines on a phone: cut to one, four parts of one story
                      read alike ("Sozin's Comet: The …" twice). */}
                  <span
                    className={`text-sm font-medium line-clamp-2 sm:line-clamp-1 ${
                      watched ? 'text-chino-muted' : 'text-white'
                    }`}
                  >
                    {e.title}
                  </span>
                </li>
              ))}
            </ol>
          </>
        ) : null}
        {/* Under the length (6.C27), with all accounts' number (6.C29). */}
        <WatchedDays
          watched={viewings}
          words={watchedTimes}
          allAccounts={allAccounts === undefined ? undefined : allAccountsTimes(allAccounts)}
          className="text-xs mt-0.5"
        />
        {progress ? (
          <div className="text-chino-accent text-xs font-medium mt-0.5">
            {remainingMin != null ? `Resume · ${remainingMin}m left` : 'Resume'}
          </div>
        ) : null}
        {!several && ep.description ? (
          <p className="text-chino-muted text-sm mt-1 line-clamp-2">{ep.description}</p>
        ) : null}
      </div>
        {/* The row's actions line: watched, then add to list - the file's,
            as everything of the row is. */}
        <div
          role="group"
          aria-label={`${epLabel} ${rowTitle}`.trim()}
          className={`relative col-span-2 justify-self-start mt-3 flex flex-wrap ${ACTION_GAP} ${pickerOpen ? 'z-40' : 'z-10'}`}
        >
          <WatchedToggle
            watched={watched}
            onMark={(day) => press(true, false, () => toggleWatched(ep.id, true, day))}
            onUnmark={() => void press(false, true, () => toggleWatched(ep.id, false))}
          />
          <AddToListControl key={ep.id} itemId={ep.id} alignX="left" onPickerOpenChange={setPickerOpen} />
          <WrongMenu key={`wrong ${ep.id}`} id={ep.id} kind="episode" name={epLabel} of={ep} />
        </div>
      </div>
    </div>
  );
  // The box sits inside the season's list with room around it, so its border
  // reads as a box and not as a row's divider.
  return several ? <div className="p-2">{row}</div> : row;
}
