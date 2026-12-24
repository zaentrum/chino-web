import { HeroSection } from '../HeroSection';
import { MediaRow } from '../MediaRow';
import { LoadingState } from '../LoadingState';
import { useItems } from '../../hooks/useItems';
import { useContinueWatching, type ContinueWatchingEntry } from '../../hooks/useContinueWatching';
import { useZapAppStartWarm } from '../../hooks/useZapPrefetch';
import { CouldntLoad } from '../CouldntLoad';
import { couldntLoad } from '../../lib/loadFailure';
import { HOME_ROWS } from '../../lib/chromeWords';
import { HOME_SWITCHED_OFF, homeSwitchedOff, rowShown, type HomeRowId } from '../../lib/homeRows';
import { openSettingsAt } from '../../lib/settingsTarget';
import { NothingYetWith } from '../addons/AddonParts';
import { useHomeRows } from '../../hooks/useHomeRows';
import { continueLine, nextUpLine, stillPictures } from '../../lib/homeStills';

// cwToCard maps a continue-watching / next-up row to the MediaCard
// props shape MediaRow consumes. Both rows show stills, 16:9 (docs/chino,
// home 4.6.2; 4.C11): an episode's still or a title's backdrop
// (lib/homeStills.ts). An episode's card is named after its show.
// continue watching says the time left under the name, "S01E03 · 24 min
// left"; next up the episode's code and name, "S01E02 · Gran Dillama"; both
// lines alike, muted, in the mono face (figure 4.5). The
// progress bar only renders when there's a saved position (`up_next` rows
// have 0).
function cwToCard(it: ContinueWatchingEntry, onRemove?: (id: string) => void) {
  const isEpisode = it.type === 'episode';
  return {
    id: it.id,
    title: isEpisode && it.series_title ? it.series_title : it.title,
    image: '',
    stills: stillPictures(it),
    caption: it.up_next ? nextUpLine(it) : continueLine(it),
    type: (isEpisode
      ? 'series'
      : it.type === 'album' || it.type === 'track'
        ? 'music'
        : 'movie') as 'series' | 'music' | 'movie',
    episode:
      isEpisode && it.season_number != null && it.episode_number != null
        ? {
            season: it.season_number,
            episode: it.episode_number,
            episodeEnd: it.episodeEnd,
            title: it.title,
          }
        : undefined,
    progress:
      it.duration_sec > 0
        ? Math.min(100, (it.position_sec / it.duration_sec) * 100)
        : undefined,
    watchedAt: it.watched_at,
    read: it,
    // Only the in-progress (non-up_next) rail surfaces the dismiss
    // affordance — "Next Up" cards are server-substituted from a
    // finished episode and there's nothing to dismiss client-side.
    onRemoveFromContinueWatching:
      onRemove && !it.up_next ? () => onRemove(it.id) : undefined,
    // Home rail: hides watched titles, so marking a card watched drops
    // it from view immediately (same idiom as the CW-remove).
    dropWhenWatched: true,
  };
}

interface HomeSectionProps {
  /** Lifted from ChinoApp so each "see all" button can switch the
      active section without going through URL routing (the SPA shell
      manages section selection in component state). */
  onNavigate?: (section: 'home' | 'movies' | 'series' | 'settings') => void;
}

/**
 * Home page. Three sections, all driven by real catalogue + per-user
 * data (no Unsplash placeholders):
 *
 *   1. Hero pulled from the first item in `Recently added` (so it
 *      changes as the library grows).
 *   2. Continue watching — items with saved progress > 30 s.
 *   3. Recently added — newest movies + shows, mixed.
 *   4. Top rated — sorted by rating server-side.
 */
export function HomeSection({ onNavigate }: HomeSectionProps) {
  // Home rails: each capped at 20 items + a "see all →" tile at the
  // end of the row that jumps to the full overview. 20 is the per-#150
  // contract — the previous looping carousel rendered each shelf twice
  // in the DOM and made it look like the catalogue was bigger than it
  // was, which read as a UI bug.
  // sort=newest exposes the catalogue's createdAt order so "Recently
  // added" actually reflects the scanner's latest cohort rather than
  // primary-key order.
  // unwatched: true — chino-api hides titles the user has finished and
  // backfills from later pages so each Home rail still returns up to
  // `limit` fresh titles. The hero (recentMovies[0]) and the Zap warm
  // pool (topRatedMovies[0]) draw from these rails, so flagging them
  // here also keeps the hero / warm candidate unwatched. Browse
  // (Movies/Series) and Search deliberately omit this so watched titles
  // stay findable for a rewatch.
  const recent = useItems(undefined, 20, 'movie', { sort: 'newest', unwatched: true });
  const recentSeries = useItems(undefined, 20, 'series', { sort: 'newest', unwatched: true });
  // Top-rated row: rating>=8 + sort by rating, so the home page surfaces
  // the user's likely highlights even when the catalogue is large.
  const topRated = useItems(undefined, 20, 'movie', { sort: 'rating', ratingMin: 8, unwatched: true });
  const { items: cw, dismiss: dismissCW } = useContinueWatching();
  // The rows the person switched off in settings are left out as a row with
  // nothing in it is (docs/chino, home 4.C26); the hero stays.
  const { hidden } = useHomeRows(true);
  const shows = (id: HomeRowId) => rowShown(hidden, id);

  // A catalog outage: every rail of titles failed and none has anything
  // to show. Home says so, instead of a page with only the rails that
  // come from elsewhere (Continue watching) and nothing to explain the
  // rest.
  const catalogDown =
    [recent, recentSeries, topRated].every((r) => r.error && !r.data) && !recent.loading;
  const retryCatalog = () => {
    recent.retry();
    recentSeries.retry();
    topRated.retry();
  };

  const recentMovies = recent.data?.source === 'katalog' ? recent.data.items : [];
  const recentShows  = recentSeries.data?.source === 'katalog' ? recentSeries.data.items : [];
  const topRatedMovies = topRated.data?.source === 'katalog' ? topRated.data.items : [];

  const hero = recentMovies[0];

  // App-start Zap warm: kick a lightweight byte-prefetch of the
  // DETERMINISTIC first Zap card so opening Zap from this cold home
  // screen is instant. We pass the TOP-RANKED candidate (top-rated
  // movie) and the hook stamps it with the fixed FIRST_CARD_RATIO seek
  // — the same deterministic card[0] the Zap screen stamps — so the
  // warmed init + seek-window segments are exactly what that card plays
  // first. Composes off the top-rated row we already fetch above — no
  // extra network, no coupling to useZapFeed. The hook is a session-once
  // no-op after the first warm and degrades to nothing when the item has
  // no usable duration. Falls back to the first recent movie when
  // top-rated hasn't resolved yet.
  useZapAppStartWarm(topRatedMovies[0] ?? recentMovies[0]);

  // The hero has gone and every row with titles is switched off: the
  // empty state, with the way to the switches (docs/chino, home 4.C26).
  const loaded = !recent.loading && !recentSeries.loading && !topRated.loading && cw !== null;
  const switchedOff =
    loaded &&
    homeSwitchedOff(
      !!hero,
      {
        'continue-watching': cw.filter((it) => !it.up_next).length,
        'next-up': cw.filter((it) => it.up_next).length,
        'recently-added-movies': recentMovies.length,
        'recently-added-shows': recentShows.length,
        'top-rated': topRatedMovies.length,
      },
      hidden,
    );
  if (switchedOff) {
    return (
      <NothingYetWith
        title={HOME_SWITCHED_OFF.title}
        sentence={HOME_SWITCHED_OFF.sentence}
        action={onNavigate ? { label: HOME_SWITCHED_OFF.action, onPress: () => { openSettingsAt('home'); onNavigate('settings'); } } : undefined}
      />
    );
  }

  return (
    <>
      {catalogDown ? (
        <CouldntLoad title={couldntLoad('the movies and shows')} error={recent.error} onRetry={retryCatalog} />
      ) : null}

      {hero ? (
        <HeroSection
          itemId={hero.id}
          itemType="movie"
          title={hero.title}
          description={hero.description || 'No description available.'}
          image={hero.backdrop_url || hero.poster_url || ''}
          year={hero.year ? String(hero.year) : undefined}
          rating={hero.rating ? hero.rating.toFixed(1) : undefined}
        />
      ) : null}

      {/* Split chino-api's continue-watching feed into two shelves:
            * Continue Watching — rows where the user is mid-episode /
              mid-movie (progress bar always renders).
            * Next Up         — rows where chino-api substituted the
              series' next episode after the user finished one
              (server stamps `up_next: true`; no progress bar).
          Standard continue-watching home layout. Same MediaCard mapper for
          both rails — only the title + filter predicate differ. */}
      {shows('continue-watching') && cw && cw.some((it) => !it.up_next) ? (
        <MediaRow
          title={HOME_ROWS.continueWatching}
          noLoop
          stills
          items={cw.filter((it) => !it.up_next).map((it) => cwToCard(it, dismissCW))}
        />
      ) : null}

      {shows('next-up') && cw && cw.some((it) => it.up_next) ? (
        <MediaRow
          title={HOME_ROWS.nextUp}
          noLoop
          stills
          items={cw.filter((it) => it.up_next).map((it) => cwToCard(it))}
        />
      ) : null}

      {shows('recently-added-movies') && recentMovies.length > 0 ? (
        <MediaRow
          title={HOME_ROWS.recentMovies}
          onSeeAll={onNavigate ? () => onNavigate('movies') : undefined}
          items={recentMovies.map((it) => ({
            id: it.id,
            title: it.title,
            image: it.poster_url || '',
            year: it.year ? String(it.year) : undefined,
            rating: it.rating ? it.rating.toFixed(1) : undefined,
            type: 'movie',
            watchedAt: it.watched_at,
            read: it,
            dropWhenWatched: true,
          }))}
        />
      ) : null}

      {shows('recently-added-shows') && recentShows.length > 0 ? (
        <MediaRow
          title={HOME_ROWS.recentShows}
          onSeeAll={onNavigate ? () => onNavigate('series') : undefined}
          items={recentShows.map((it) => ({
            id: it.id,
            title: it.title,
            image: it.poster_url || '',
            year: it.year ? String(it.year) : undefined,
            rating: it.rating ? it.rating.toFixed(1) : undefined,
            type: 'series',
            watchedAt: it.watched_at,
            read: it,
            dropWhenWatched: true,
          }))}
        />
      ) : null}

      {shows('top-rated') && topRatedMovies.length > 0 ? (
        <MediaRow
          title={HOME_ROWS.topRated}
          onSeeAll={onNavigate ? () => onNavigate('movies') : undefined}
          items={topRatedMovies.map((it) => ({
            id: it.id,
            title: it.title,
            image: it.poster_url || '',
            year: it.year ? String(it.year) : undefined,
            rating: it.rating ? it.rating.toFixed(1) : undefined,
            type: 'movie',
            watchedAt: it.watched_at,
            read: it,
            dropWhenWatched: true,
          }))}
        />
      ) : null}

      {recent.loading && recentMovies.length === 0 ? (
        <LoadingState variant="full" />
      ) : null}
    </>
  );
}
