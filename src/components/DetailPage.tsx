import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from 'react-oidc-context';
import { ArrowLeft, Clapperboard, House, Loader2, Play, Star, Youtube } from 'lucide-react';
import { useLikes } from '../hooks/useUserFlags';
import { useShownMark, useWatchedToggle } from '../hooks/useWatchedToggle';
import { useItem } from '../hooks/useItem';
import { useSeriesEpisodes } from '../hooks/useSeriesEpisodes';
import { useSimilarItems } from '../hooks/useSimilarItems';
import { useContinueWatching } from '../hooks/useContinueWatching';
import { useViewings } from '../hooks/useViewings';
import { WatchedDays } from './WatchedDays';
import { allAccountsAverage, allAccountsTimes, watchedThrough, watchedTimes } from '../lib/viewings';
import { usePlayTitle } from '../hooks/usePlayTitle';
import { useCatalogGen } from '../hooks/useCatalogEvents';
import { AddToListControl, LikedToggle, WatchedToggle } from './TitleActions';
import { WrongMenu } from './WrongMenu';
import { wrongKind } from '../lib/wrongTitle';
import { wrongTitleOffered } from '../lib/runtimeConfig';
import { EpisodesList, type EpisodeProgress } from './EpisodesList';
import { useChosenStart } from '../hooks/useChosenStart';
import { FadeImage } from './FadeImage';
import { CastNames, Starring } from './Credits';
import { MetaItem } from './MetaItem';
import { toApp } from '../lib/basepath';
import { markAgainShown } from '../lib/markDay';
import { groupCredits } from '../lib/credits';
import { subtitleLanguageNames } from '../lib/subtitles';
import { ratingBadge } from '../lib/ratings';
import { KIND_BADGE, kindWord } from '../lib/chromeWords';
import { trailerChoice, trailerPath } from '../lib/trailers';
import { episodeCode } from '../lib/episodeFiles';
import { seriesPlayTarget } from '../lib/seriesPlay';
import {
  ACTION_FOCUS,
  ACTION_GAP,
  ACTION_HEIGHT,
  ACTION_LABEL,
  GIVES_UP_ICON,
  GIVES_UP_LABEL,
  GIVES_UP_TEXT,
  ONE_LINE_ROW,
  ONE_LINE_ROW_TRAILER,
  PLAY_GIVES,
  TRAILER_GIVES,
  OFF_LOOK,
  PLAY,
  PLAY_LOOK,
  START_OVER,
  TRAILER,
  resumeLabel,
  seriesPlayLabel,
} from '../lib/titleActions';
import { MediaRow } from './MediaRow';
import { TitleSections } from './addons/TitleSections';
import { sectionTitleId } from '../lib/titleSections';
import { CouldntLoadPage, StatusPage } from './StatusPage';
import { CouldntLoad } from './CouldntLoad';
import { couldntLoad, removedTitle } from '../lib/loadFailure';
import { SCREEN_BAR } from '../lib/phoneFrame';

interface DetailPageProps {
  itemId: string;
}

/**
 * Movie / show detail page. Renders backdrop hero + poster + metadata +
 * play / resume buttons. For series, also renders an Episodes accordion.
 * Fetches catalogue metadata and the saved playback position in parallel
 * so the "Resume from X" button shows immediately if relevant.
 */
export function DetailPage({ itemId }: DetailPageProps) {
  const auth = useAuth();
  const { data, status, error, retry } = useItem(itemId);
  // While a device is chosen, play, resume and start over start there.
  const elsewhere = useChosenStart();
  // Live refresh generation — bumps on catalog changes and on a bfcache
  // Back restore. Wired into the resume-position effect below so the
  // header Resume button refetches alongside the CW-driven row state
  // instead of showing the pre-playback position.
  const gen = useCatalogGen();
  const [resumeSec, setResumeSec] = useState<number>(0);

  // Episodes are fetched only for type=series — the hook short-circuits
  // when the id is undefined.
  const isSeries = data?.type === 'series';
  const { seasons, loading: seasonsLoading, error: seasonsError, retry: retryEpisodes } = useSeriesEpisodes(isSeries ? itemId : undefined);
  // "More like this" — up to 12 recommendations scored on shared
  // genre + cast (tracker #115). Hook returns [] when nothing
  // scored above zero; the row below short-circuits in that case.
  const { items: similar, loading: similarLoading } = useSimilarItems(itemId, 12);
  // The sections of the server's addons stand after "More like this", or
  // last where the title has none: they are asked once the page's own parts
  // show, the title and that row answered (docs/chino, addons in the apps,
  // 19.5.2). Once asked, a later read of the row keeps them.
  const [partsShownFor, setPartsShownFor] = useState<string | null>(null);
  useEffect(() => {
    if (!similarLoading) setPartsShownFor(itemId);
  }, [similarLoading, itemId]);
  // Per-episode resume state for the Episodes accordion. The
  // /series/{id}/episodes payload carries NO per-user progress, so
  // cross-reference the continue-watching feed (it carries
  // position/duration for episodes too). Canonical cross-client
  // resume-row predicate: include iff !up_next && position_sec > 30 &&
  // (duration_sec <= 0 || position_sec < duration_sec - 60). up_next
  // rows are server-substituted "next episode" suggestions with no real
  // progress; <= 30 s isn't meaningfully started; >= duration - 60 is
  // the server's own finished cutoff. Rows with duration_sec <= 0 are
  // KEPT — the episode row falls back to the catalogue runtime
  // (duration_ms/1000) for the bar + remaining label.
  //
  // enabled: movie pages never mount the Episodes accordion, so the
  // /me/continue-watching fetch would be wasted there. `data?.type !==
  // 'movie'` is the simplest correct gate: fetch while the type is
  // still unknown (data == null) and for series; skip once the item is
  // known to be a movie. (An in-flight fetch from the unknown phase is
  // aborted by the hook's effect cleanup when the gate flips false.)
  const { items: cwItems } = useContinueWatching({ enabled: data?.type !== 'movie' });
  const episodeProgress = useMemo(() => {
    const map: Record<string, EpisodeProgress> = {};
    for (const it of cwItems ?? []) {
      if (it.up_next) continue;
      if (!(it.position_sec > 30)) continue;
      if (it.duration_sec > 0 && it.position_sec >= it.duration_sec - 60) continue;
      map[it.id] = { position_sec: it.position_sec, duration_sec: it.duration_sec };
    }
    return map;
  }, [cwItems]);
  // How many times it was watched, and when (6.C27): asked once the title is
  // known to have a page of its own - an episode's id leads to its show's.
  const viewings = useViewings(data?.type === 'movie' || data?.type === 'series' ? itemId : undefined);
  const likes = useLikes();
  const liked = likes.has(itemId);

  // What Play on a series plays - a series has no stream of its own - as
  // the TV app has it (lib/seriesPlay.ts): the episode the viewer is in,
  // resumed, or the next one, else S01E01. null while Continue watching or
  // the episodes are still coming, and for a series with no episodes. The
  // episodes that couldn't load are not known: Play looks it up itself.
  const seriesKnown = isSeries && cwItems !== null && !seasonsLoading && !seasonsError;
  const seriesPlay = useMemo(
    () => (seriesKnown ? seriesPlayTarget(itemId, cwItems, seasons) : null),
    [seriesKnown, itemId, cwItems, seasons],
  );
  // Until then Play looks the episode up itself (usePlayTitle).
  const { play: playTitle, pending: playPending } = usePlayTitle();

  // Watched state: seed from the catalogue payload's watched_at stamp,
  // override locally on toggle so the button reflects the user's most
  // recent click without a refetch. Starting over when itemId changes
  // matters because <DetailPage> is reused across navigations.
  const toggleWatched = useWatchedToggle();
  const { shown, press } = useShownMark(itemId, data ?? undefined);
  const watched = shown ?? !!data?.watched_at;

  // Resume position. `gen` in the deps refetches it on catalog bumps —
  // most importantly the bfcache Back restore, where the pre-playback
  // position would otherwise stick on the Resume button.
  useEffect(() => {
    if (auth.isLoading || !auth.isAuthenticated) return;
    const ctrl = new AbortController();
    fetch(`/api/v1/items/${itemId}/progress`, {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${auth.user?.access_token ?? ''}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setResumeSec(typeof j?.position_sec === 'number' ? j.position_sec : 0))
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [itemId, auth.isAuthenticated, auth.isLoading, auth.user?.access_token, gen]);

  // An episode id has no standalone detail page — it duplicates the
  // series' Episodes list. Redirect to the parent series detail with the
  // episode carried in ?ep= so the season overview focuses + highlights
  // it. replace() keeps the episode URL out of history.
  const redirectEpisodeId =
    data?.type === 'episode' && data.parent_id ? data.parent_id : null;
  useEffect(() => {
    if (redirectEpisodeId) {
      window.location.replace(
        toApp(`/i/${encodeURIComponent(redirectEpisodeId)}?ep=${encodeURIComponent(itemId)}`),
      );
    }
  }, [redirectEpisodeId, itemId]);

  // Not there, or not loaded: say which, and why, with a way back — not a
  // spinner that never stops (docs/chino, playback: when a page couldn't
  // load).
  if (status === 'not-found') return <StatusPage title={removedTitle('title')} />;
  if (status === 'error' && !data) return <CouldntLoadPage what="this title" thing="title" error={error} onRetry={retry} />;

  // The spinner until the title is there; a read of it again - the
  // catalog changed, a new stream token - keeps the page as it is, and the
  // sections of the server's addons with it (19.5.2), until it is answered.
  if (!data || redirectEpisodeId) {
    return (
      <div className="min-h-screen bg-chino-bg text-chino-muted flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin" aria-label="Loading" />
      </div>
    );
  }

  // Deep-link focus: /i/<seriesId>?ep=<episodeId> focuses that episode in
  // the season overview.
  const focusEpisodeId =
    new URLSearchParams(window.location.search).get('ep') || undefined;

  const goPlayer = (resume?: boolean) => {
    const over = !resume && resumeSec > 30;
    const positionSec = resume ? Math.floor(resumeSec) : undefined;
    const button = resume ? 'resume' : over ? 'over' : 'play';
    if (elsewhere.press(button, { itemId, title: data.title, code: null, positionSec, over })) return;
    // The player auto-resumes by default. Pass ?startover=1 to force a
    // clean start, ?resume=<sec> as a hint for the resume-from path.
    const qp = resume ? `?resume=${resumeSec}` : resumeSec > 30 ? '?startover=1' : '';
    window.location.assign(toApp(`/player/${encodeURIComponent(itemId)}${qp}`));
  };
  // A series' episode, resumed where the viewer is, or from the start.
  const goEpisode = (episodeId: string, resumeAt: number | null) => {
    const over = resumeAt == null && !!seriesPlay && seriesPlay.resumeSec > 0;
    const positionSec = resumeAt == null ? undefined : Math.floor(resumeAt);
    const button = resumeAt != null ? 'resume' : over ? 'over' : 'play';
    if (elsewhere.press(button, { itemId: episodeId, title: data.title, code: seriesCode, positionSec, over })) return;
    const qp = resumeAt != null ? `?resume=${resumeAt}` : seriesPlay && seriesPlay.resumeSec > 0 ? '?startover=1' : '';
    window.location.assign(toApp(`/player/${encodeURIComponent(episodeId)}${qp}`));
  };
  const seriesCode =
    seriesPlay && seriesPlay.season != null && seriesPlay.episode != null
      ? episodeCode(seriesPlay.season, seriesPlay.episode, seriesPlay.episodeEnd)
      : null;

  const runtimeMin = data.duration_ms ? Math.round(data.duration_ms / 60_000) : 0;
  const runtimeText = runtimeMin
    ? runtimeMin >= 60
      ? `${Math.floor(runtimeMin / 60)}h ${runtimeMin % 60}m`
      : `${runtimeMin}m`
    : null;

  // The actors, and the rest of the credits by role ("Created by",
  // "Directors", "Music", …) in the order lib/credits.ts lists them.
  const { actors, crew } = groupCredits(data.cast);
  // Not a language the title has only foreign-language parts in (12.C4).
  const subtitleNames = subtitleLanguageNames(data.subtitles ?? []);
  // The trailer this server plays, on the trailer page; else the link to
  // one online (lib/trailers.ts). A movie's or a series'.
  const trailer = trailerChoice(data);
  const rated = ratingBadge(data);
  // All accounts' number (6.C29): none where the server says none, and a
  // show's 0 is one.
  const allAccounts =
    viewings?.all_accounts === undefined
      ? undefined
      : (isSeries ? allAccountsAverage : allAccountsTimes)(viewings.all_accounts);
  // A marked title's row on one line on a phone, unless start over stands in
  // it too: that one has no icon to shrink to, so the row wraps.
  const resumes = isSeries ? !!seriesPlay && seriesPlay.resumeSec > 0 : resumeSec > 30;
  // With the page's menu the row has no room for one line: it wraps, a
  // control as a whole (6.5.1, figure 6.18).
  const oneLine = markAgainShown(watched) && !resumes && !wrongTitleOffered();
  const playGives = oneLine ? `${GIVES_UP_LABEL} ${PLAY_GIVES}` : '';
  const trailerGives = oneLine ? `${GIVES_UP_LABEL} ${TRAILER_GIVES}` : '';
  const iconGives = oneLine ? GIVES_UP_ICON : '';
  // A button's icon, or the loader while the chosen device's answer is waited for.
  const mark = (button: string, icon: ReactNode) =>
    elsewhere.busy === button ? <Loader2 aria-hidden className="w-5 h-5 animate-spin" /> : icon;
  const textGives = oneLine ? GIVES_UP_TEXT : '';
  // The title the addons' sections are asked for: this one, or an
  // episode's show (lib/titleSections.ts).
  const sectionsFor = partsShownFor === itemId ? sectionTitleId(data, itemId) : null;
  // What the menu's item names: a movie or a show (an episode leads here).
  const kind = wrongKind(data.type);

  return (
    <div className="min-h-screen bg-chino-bg pb-[var(--chino-device-bar)] text-white">
      {/* Hero: full-width backdrop with a top-to-bottom gradient that
          fades into the page bg so the content below sits flush.
          aspect-[21/9] gives a cinematic shape on phones; max-h cap
          (60vh) keeps the title + Play button above the fold on
          typical desktop monitors so the user doesn't have to scroll
          to find the actionable controls. */}
      <div className="relative">
        <div className="aspect-[21/9] max-h-[60vh] w-full overflow-hidden">
          <FadeImage
            src={data.backdrop_url}
            alt=""
            fallbackTitle={data.title}
            className="w-full h-full object-cover opacity-70"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-chino-bg via-chino-bg/40 to-transparent" />
        </div>
        {/* Back and Home 1rem under the status bar's inset: the
            backdrop reaches up behind a translucent one, they don't. */}
        <button
          onClick={() => { if (window.history.length > 1) window.history.back(); else window.location.assign(toApp('/')); }}
          className="absolute top-[calc(1rem+var(--chino-safe-top))] left-4 p-2 bg-black/50 hover:bg-black/70 transition-colors"
          title={SCREEN_BAR.back}
          aria-label={SCREEN_BAR.back}
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <button
          onClick={() => window.location.assign(toApp('/'))}
          className="absolute top-[calc(1rem+var(--chino-safe-top))] left-16 p-2 bg-black/50 hover:bg-black/70 transition-colors"
          title="Home"
          aria-label="Home"
        >
          <House className="w-5 h-5" />
        </button>
      </div>

      {/* Content overlapping the backdrop. */}
      <div className="max-w-6xl mx-auto px-6 -mt-[min(8rem,calc(min(42.857vw,60vh)-4rem-var(--chino-safe-top)))] md:-mt-32 relative z-10 pb-16">
        <div className="flex flex-col md:flex-row gap-8">
          <FadeImage
            src={data.poster_url}
            alt={data.title}
            fallbackTitle={data.title}
            className="w-48 md:w-64 aspect-[2/3] self-start rounded-lg shadow-2xl object-cover shrink-0"
          />
          <div className="flex-1 pt-4">
            <h1 className="text-3xl md:text-4xl font-bold mb-2">{data.title}</h1>
            {data.tagline ? (
              <p className="italic text-chino-muted mb-4">{data.tagline}</p>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 text-sm text-chino-text mb-4">
              {data.year ? <span>{data.year}</span> : null}
              {runtimeText ? (
                <>
                  <span className="text-chino-muted">•</span>
                  <span>{runtimeText}</span>
                </>
              ) : null}
              {data.rating ? (
                <>
                  <span className="text-chino-muted">•</span>
                  <span className="inline-flex items-center gap-1">
                    <Star className="w-4 h-4 fill-chino-accent text-chino-accent" />
                    {data.rating.toFixed(1)}
                  </span>
                </>
              ) : null}
              {rated ? (
                <span
                  className="px-1.5 py-0.5 border border-chino-muted text-chino-fg text-xs font-semibold tracking-wide"
                  title={rated.title}
                >
                  {rated.text}
                </span>
              ) : null}
              {/* The kind in the grid's and the nav's word: a show, a
                  movie - never the catalogue's "series". */}
              {data.type ? <span className={KIND_BADGE}>{kindWord(data.type)}</span> : null}
            </div>

            {data.genres && data.genres.length > 0 ? (
              <div className="flex flex-wrap gap-2 mb-5">
                {data.genres.map((g) => (
                  <span
                    key={g}
                    className="px-3 py-1 bg-chino-surface-2 text-chino-text text-xs border border-chino-border"
                  >
                    {g}
                  </span>
                ))}
              </div>
            ) : null}

            {/* The title actions (docs/chino, title actions): play, or
                resume and start over, then trailer, add to list, watched
                and liked - every control 48 px tall, 8 px apart, a control
                wrapping as a whole, its label lowercase in the mono face. */}
            <div className={`flex flex-wrap ${ACTION_GAP} mb-6 ${oneLine ? `${ONE_LINE_ROW} ${trailer ? ONE_LINE_ROW_TRAILER : ''}` : ''}`}>
              {isSeries ? (
                // A series plays an episode, named by its code: the one
                // the viewer is in ("resume S01E03", and start over, which
                // plays it from its beginning), the next ("play S01E02"),
                // or S01E01. Its position is in its row below.
                seriesPlay ? (
                  seriesPlay.resumeSec > 0 ? (
                    <>
                      <button
                        onClick={() => goEpisode(seriesPlay.episodeId, seriesPlay.resumeSec)}
                        className={`${ACTION_HEIGHT} px-5 ${PLAY_LOOK} ${ACTION_FOCUS} ${ACTION_LABEL} font-medium flex items-center gap-2 shrink-0`}
                      >
                        {mark('resume', <Play aria-hidden className="w-5 h-5 fill-current" />)}
                        {seriesPlayLabel(true, seriesCode)}
                      </button>
                      <button
                        onClick={() => goEpisode(seriesPlay.episodeId, null)}
                        className={`${ACTION_HEIGHT} px-5 ${OFF_LOOK} ${ACTION_FOCUS} ${ACTION_LABEL} font-medium flex items-center gap-2 shrink-0`}
                      >
                        {mark('over', null)}
                        {START_OVER}
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => goEpisode(seriesPlay.episodeId, null)}
                      className={`${ACTION_HEIGHT} px-5 ${PLAY_LOOK} ${ACTION_FOCUS} ${ACTION_LABEL} font-medium flex items-center gap-2 shrink-0 ${playGives}`}
                      title={seriesPlayLabel(false, seriesCode)}
                    >
                      {mark('play', <Play aria-hidden className={`w-5 h-5 fill-current ${iconGives}`} />)}
                      <span className={textGives}>{seriesPlayLabel(false, seriesCode)}</span>
                    </button>
                  )
                ) : !seriesKnown ? (
                  <button
                    onClick={() => void playTitle(itemId, 'series')}
                    disabled={playPending}
                    className={`${ACTION_HEIGHT} px-5 ${PLAY_LOOK} ${ACTION_FOCUS} ${ACTION_LABEL} font-medium flex items-center gap-2 shrink-0 disabled:opacity-60`}
                  >
                    <Play aria-hidden className="w-5 h-5 fill-current" />
                    {PLAY}
                  </button>
                ) : null
              ) : resumeSec > 30 ? (
                <>
                  <button
                    onClick={() => goPlayer(true)}
                    className={`${ACTION_HEIGHT} px-5 ${PLAY_LOOK} ${ACTION_FOCUS} ${ACTION_LABEL} font-medium flex items-center gap-2 shrink-0`}
                  >
                    {mark('resume', <Play aria-hidden className="w-5 h-5 fill-current" />)}
                    {resumeLabel(resumeSec)}
                  </button>
                  <button
                    onClick={() => goPlayer(false)}
                    className={`${ACTION_HEIGHT} px-5 ${OFF_LOOK} ${ACTION_FOCUS} ${ACTION_LABEL} font-medium flex items-center gap-2 shrink-0`}
                  >
                    {mark('over', null)}
                    {START_OVER}
                  </button>
                </>
              ) : (
                <button
                  onClick={() => goPlayer(false)}
                  className={`${ACTION_HEIGHT} px-5 ${PLAY_LOOK} ${ACTION_FOCUS} ${ACTION_LABEL} font-medium flex items-center gap-2 shrink-0 ${playGives}`}
                >
                  {mark('play', <Play aria-hidden className={`w-5 h-5 fill-current ${iconGives}`} />)}
                  <span className={textGives}>{PLAY}</span>
                </button>
              )}
              {trailer?.local ? (
                <a
                  href={toApp(trailerPath(itemId, trailer.extra.id))}
                  className={`${ACTION_HEIGHT} px-4 ${OFF_LOOK} ${ACTION_FOCUS} ${ACTION_LABEL} font-medium flex items-center gap-2 shrink-0 ${trailerGives}`}
                  title="Play the trailer"
                >
                  <Clapperboard aria-hidden className={`w-5 h-5 ${iconGives}`} />
                  <span className={textGives}>{TRAILER}</span>
                </a>
              ) : trailer ? (
                <a
                  href={trailer.link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${ACTION_HEIGHT} px-4 ${OFF_LOOK} ${ACTION_FOCUS} ${ACTION_LABEL} font-medium flex items-center gap-2 shrink-0 ${trailerGives}`}
                  title="Watch trailer on YouTube"
                >
                  <Youtube aria-hidden className={`w-5 h-5 ${iconGives}`} />
                  <span className={textGives}>{TRAILER}</span>
                </a>
              ) : null}
              <AddToListControl key={itemId} itemId={itemId} tight={oneLine} />
              <WatchedToggle
                tight={oneLine}
                watched={watched}
                onMark={(day) => press(true, false, () => toggleWatched(itemId, true, day))}
                onUnmark={() => void press(false, true, () => toggleWatched(itemId, false))}
              />
              <LikedToggle tight={oneLine} liked={liked} onToggle={() => void likes.toggle(itemId, !liked)} />
              {/* The page's menu, last (6.C31): of the title as it was read,
                  never of the one the person has gone on to. */}
              {kind ? (
                <WrongMenu key={`wrong ${data.id}`} id={data.id} kind={kind} name={data.title} of={data} />
              ) : null}
            </div>

            {/* After the title row, before the description (6.C27): a movie's
                viewings, or a show's full run-throughs, and all accounts'
                number (6.C29). */}
            <WatchedDays
              key={itemId}
              opens
              watched={viewings}
              words={isSeries ? watchedThrough : watchedTimes}
              allAccounts={allAccounts}
              className="-mt-2 mb-6 max-w-3xl text-sm"
            />

            {data.description ? (
              <p className="text-chino-text leading-relaxed max-w-3xl whitespace-pre-line">
                {data.description}
              </p>
            ) : (
              <p className="text-chino-muted italic">No description available.</p>
            )}

            {/* Meta strip: cast, the crew by role, subtitles. Two columns
                on a phone too: a film credits half a dozen roles now, and
                one block per row made the strip twice as long. */}
            <div className="mt-6 grid grid-cols-2 gap-4 max-w-3xl text-sm">
              {actors.length > 0 ? <Starring actors={actors} /> : null}
              {crew.map((group) => (
                <MetaItem key={group.role} label={group.label}>
                  <CastNames people={group.people} />
                </MetaItem>
              ))}
              {subtitleNames.length > 0 ? <MetaItem label="Subtitles">{subtitleNames.join(', ')}</MetaItem> : null}
              {data.segments && data.segments.count > 0 ? (
                <MetaItem label="Analyzed">
                  {[data.segments.has_intro && 'Intro', data.segments.has_credits && 'Credits', data.segments.has_recap && 'Recap']
                    .filter(Boolean)
                    .join(' · ') || 'Segments available'}
                </MetaItem>
              ) : null}
            </div>
          </div>
        </div>

        {isSeries ? (
          seasonsError && !seasonsLoading ? (
            // Where the episodes go: they couldn't load, and why - not a
            // series with nothing in it.
            <CouldntLoad title={couldntLoad('the episodes')} error={seasonsError} onRetry={retryEpisodes} quiet />
          ) : (
            <EpisodesList seasons={seasons} focusEpisodeId={focusEpisodeId} progressById={episodeProgress} viewingsById={viewings?.episodes} allAccountsById={viewings?.episodes_all_accounts} elsewhere={elsewhere} />
          )
        ) : null}

        {/* "More like this" — only renders when the backend scored at
            least one candidate (#115). Episode detail pages don't
            mount this — the row is for the top-level title only,
            which matches the backend filter (it short-circuits when
            the source is an episode). */}
        <div className="mt-10 empty:hidden">
          {similar.length > 0 ? (
            <MediaRow
              title="More like this"
              noLoop
              items={similar.map((it) => ({
                id: it.id,
                title: it.title,
                image: it.poster_url || '',
                year: it.year ? String(it.year) : undefined,
                rating: it.rating ? it.rating.toFixed(1) : undefined,
                type: (it.type === 'series' ? 'series' : 'movie') as 'series' | 'movie',
                watchedAt: it.watched_at,
                read: it,
              }))}
            />
          ) : null}

          {/* The sections of the server's addons, after "More like this",
              or last on the page: three at the most, lines of facts or a
              row of cards, each left out with its heading while it holds
              nothing (docs/chino, addons in the apps, 19.5.2). Nothing of
              an addon joins the row of actions above. */}
          {sectionsFor ? <TitleSections title={sectionsFor} /> : null}
        </div>
      </div>
    </div>
  );
}
