import { useEffect, useRef, useState } from 'react';
import { Check, MoreVertical, Play, X } from 'lucide-react';
import { FadeImage } from './FadeImage';
import { stillAfter, type StillPicture } from '../lib/homeStills';
import { useWatchlist } from '../hooks/useUserFlags';
import { useShownMark, useWatchedToggle, type MarkRead } from '../hooks/useWatchedToggle';
import { usePlayTitle } from '../hooks/usePlayTitle';
import { toApp } from '../lib/basepath';
import { episodeCode } from '../lib/episodeFiles';
import { StatusMark } from './TitleActions';
import { PLAY, REMOVE_FROM_CONTINUE_WATCHING, RESUME, watchedName } from '../lib/titleActions';

interface MediaCardProps {
  id?: string;
  title: string;
  image: string;
  year?: string;
  rating?: string;
  type: 'movie' | 'series' | 'music' | 'tv';
  episode?: {
    season: number;
    episode: number;
    /** The last episode number of a file that holds several: S03E18–19. */
    episodeEnd?: number;
    title: string;
  };
  progress?: number;
  watchedAt?: string | null;
  // The item as it was read, `watchedAt` out of it: a later read says what
  // the card shows of its mark over what was pressed here (useShownMark).
  read?: MarkRead;
  // When set, the card adds a "Remove from Continue Watching" item to
  // its menu. Only the in-progress home rail wires this — other rails
  // leave it undefined and the item is omitted. The menu itself is on
  // every card (it always carries play and the watched toggle), so this
  // prop only gates the extra item.
  onRemoveFromContinueWatching?: () => void;
  // When true, marking the card watched removes it from view
  // optimistically (collapse + unmount), the way the CW-remove action
  // does. The Home rails set this because they request `unwatched=true`
  // and hide watched titles — a freshly-watched card would otherwise
  // linger until the next refetch. Browse / Search / Watchlist leave it
  // undefined so the watched mark appears on the card instead.
  dropWhenWatched?: boolean;
  // A line under the year/rating naming someone's credit on the title —
  // the person page's filmography sets it ("Director · Writer"). Cards
  // without it look as they always have.
  credit?: string;
  // The number a most watched order ranks by, "1.5 times" (5.C23). One
  // line, under the menu's button.
  times?: string;
  // A still, 16:9, in place of the poster: home's continue watching and
  // next up (docs/chino, home 4.6.2). The pictures it tries in order, one
  // that doesn't load giving way to the next and the last to the
  // placeholder (lib/homeStills.ts); `image` is not used then.
  stills?: readonly StillPicture[];
  // What the card says under its name in place of the year and the
  // rating, in the mono face: continue watching's "S01E03 · 24 min left",
  // next up's "S01E02 · Gran Dillama". An empty one keeps its line.
  caption?: string;
}

/**
 * A title's card: its poster and name, a click opens the title's page
 * (`/i/<id>`). Nothing is drawn over the artwork but its status marks
 * (docs/chino, title actions: nothing on artwork) - the Watchlist bookmark
 * dark on blue, the watched check dark on green, and the progress bar -
 * drawn as the title page's actions are when on. Its actions are on the
 * title's page, and in the card's menu, whose button sits by the name
 * under the poster: play (resume on Continue watching), mark as watched,
 * and on Continue watching its removal. A button over a picture has the
 * picture's contrast, and a smaller one reads as another button.
 */
export function MediaCard({ id, title, image, year, rating, type, episode, progress, watchedAt, read, onRemoveFromContinueWatching, dropWhenWatched, credit, times, stills, caption }: MediaCardProps) {
  const still = stills !== undefined;
  const [picture, setPicture] = useState<StillPicture>(() => stills?.[0] ?? { src: '', fit: 'cover' });
  const watchlist = useWatchlist();
  const inWatchlist = id ? watchlist.has(id) : false;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const { play, pending } = usePlayTitle();

  // Watched state: seed from the catalogue payload's watched_at stamp,
  // override locally on toggle so the mark + menu label reflect the
  // user's most recent click without waiting on a refetch — mirrors the
  // title page's toggle. Reuses the SAME hook the title page uses, so the
  // POST/DELETE to /me/items/{id}/watched and the chino:flag-changed
  // broadcast are not re-implemented here.
  const toggleWatched = useWatchedToggle();
  const { shown, press } = useShownMark(id ?? '', read);
  const watched = shown ?? !!watchedAt;
  // On rails that hide watched titles (`dropWhenWatched`), a card the
  // user just marked watched is collapsed out of view immediately — the
  // optimistic equivalent of the CW-remove, and back if the mark is refused.
  // The chino:flag-changed broadcast lets the rail reconcile on its next
  // refetch.
  const dismissed = !!dropWhenWatched && shown === true;

  const onToggleWatched = () => {
    if (!id) return;
    const next = !watched;
    // A show's card (not an episode's) waits for the answer: a mark that
    // didn't go must not look marked (6.C28).
    const atOnce = !(type === 'series' && !episode);
    void press(next, atOnce, () => toggleWatched(id, next));
  };

  // Close the menu when the user clicks anywhere outside it, or presses
  // Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);
  const openDetail = () => {
    if (id) window.location.assign(toApp(`/i/${encodeURIComponent(id)}`));
  };
  const resumes = progress !== undefined && progress > 0;
  const openPlayer = () => {
    if (!id) return;
    // Continue-watching cards carry `progress` — playing from there
    // means "resume", so the player should land mid-stream without
    // any "Resume from X?" dialog. The flag is consumed by PlayerPage
    // via the URL query.
    const resumeHint = resumes ? '?autoresume=1' : '';
    // A series card (not an episode's, which carries `episode`) plays
    // the series' next episode or S01E01 — not the series' own id.
    void play(id, type === 'series' && !episode ? 'series' : 'movie', resumeHint);
  };

  // Collapsed-out: once marked watched on a drop-when-watched rail the
  // card unmounts itself. The rail's next refetch (driven by the
  // chino:flag-changed broadcast / a navigation) drops it server-side
  // too; until then the optimistic unmount keeps it out of view.
  if (dismissed) return null;

  // An action menu's items: one action a line, in the mono face,
  // lowercase, as the account menu's.
  const menuItem = 'w-full flex items-center gap-2 text-left px-3 py-2 text-sm font-mono text-chino-text hover:bg-chino-surface-2';
  return (
    <div
      // scale-[1.03] is subtle on purpose: at 4K the overview grid is
      // dense enough that a stronger pop reads as visually disruptive.
      // The menu lifts the card over its neighbours while it is open.
      className={`group/card relative rounded-lg bg-chino-surface cursor-pointer transition-transform hover:scale-[1.03] ${menuOpen ? 'z-50' : ''}`}
      onClick={openDetail}
    >
      <div className={`${still ? 'aspect-video bg-chino-bg-2' : 'aspect-[2/3]'} relative overflow-hidden`}>
        {/* fallbackTitle routes a missing / 404 poster to the DS artwork
            placeholder (title initials, square corners) instead of a
            broken-image glyph or empty box. */}
        <FadeImage
          src={still ? picture.src : image}
          alt={title}
          fallbackTitle={title}
          className={`w-full h-full ${still && picture.fit === 'contain' ? 'object-contain' : 'object-cover'}`}
          loading="lazy"
          decoding="async"
          onError={
            still
              ? (e) => {
                  const next = stillAfter(stills, picture.src);
                  // The next picture loads at once; none left, the placeholder.
                  if (next.src) e.currentTarget.src = next.src;
                  setPicture(next);
                }
              : undefined
          }
        />

        {/* The status marks, marks and not buttons: the card stays
            clickable through them. The Watchlist top-left, watched
            top-right, so the two never collide. */}
        {inWatchlist ? <StatusMark meaning="watchlist" className="absolute top-2 left-2" /> : null}
        {watched ? <StatusMark meaning="watched" className="absolute top-2 right-2" /> : null}

        {progress !== undefined && progress > 0 && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-chino-border">
            <div className="h-full bg-chino-accent" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>

      {/* The caption: the name, and the card's menu beside it. The menu
          opens over the poster at the card's own width, so a rail never
          cuts it off at either end. */}
      {/* A poster's caption below 640 px, three to a line: the name takes the
          card's width and up to two lines, their room kept so the cards of a
          row stay as high as each other; the menu stands with the year and the
          rating. */}
      <div ref={menuRef} className={`relative p-3 flex items-start gap-1 ${still ? '' : 'max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-0 max-sm:px-2'}`}>
        <div className={`flex-1 min-w-0 ${still ? '' : 'max-sm:contents'}`}>
          <h3 className={`text-chino-text font-medium ${still ? 'truncate' : 'max-sm:col-span-2 max-sm:line-clamp-2 max-sm:min-h-12 max-sm:break-words sm:truncate'}`}>{title}</h3>

          {caption !== undefined ? (
            <div className="mt-1 min-h-5 font-mono text-[0.8125rem] leading-5 text-chino-muted truncate">{caption}</div>
          ) : episode ? (
            // Episode subtitle mirrors the movie year·rating row so the
            // card stays the same height as its siblings in the Continue
            // Watching strip. SxxExx (no space) matches the standard
            // file-naming convention and is tighter than 'S1 E1'.
            <div className={`flex items-center gap-2 mt-1 text-sm text-chino-muted truncate ${still ? '' : 'max-sm:col-start-1 max-sm:col-span-2 max-sm:row-start-2 max-sm:mt-2 max-sm:pr-7'}`}>
              <span className="text-chino-accent shrink-0">
                {episodeCode(episode.season, episode.episode, episode.episodeEnd)}
              </span>
              {episode.title ? (
                <>
                  <span className="shrink-0">·</span>
                  <span className="truncate">{episode.title}</span>
                </>
              ) : null}
            </div>
          ) : (
            <div className={`flex items-center gap-2 mt-1 text-sm text-chino-muted ${still ? '' : 'max-sm:col-start-1 max-sm:col-span-2 max-sm:row-start-2 max-sm:mt-2 max-sm:gap-1'}`}>
              {year && <span>{year}</span>}
              {rating && (
                <>
                  <span>•</span>
                  <span className="text-chino-accent">{rating}</span>
                </>
              )}
            </div>
          )}
          {times ? <div className="max-sm:col-span-2 mt-1 text-xs text-chino-muted whitespace-nowrap">{times}</div> : null}
          {credit ? (
            <div className="max-sm:col-span-2 mt-1 text-xs text-chino-muted line-clamp-2" title={credit}>
              {credit}
            </div>
          ) : null}
        </div>

        {/* The card's menu, by its name and off the artwork. */}
        {id ? (
          <>
            <button
              type="button"
              // Below 640 px a poster's button stands on the year's line, 44 px
              // square: into the caption's padding where nothing follows.
              className={`shrink-0 -mr-2 -mt-1 w-10 h-12 flex items-center justify-center text-chino-muted hover:text-chino-fg hover:bg-chino-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-chino-cyan ${still ? '' : `max-sm:relative max-sm:col-start-2 max-sm:row-start-2 max-sm:w-11 max-sm:h-11 max-sm:justify-end max-sm:pr-1 ${times || credit ? '' : 'max-sm:-mb-3'}`}`}
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((v) => !v);
              }}
              aria-label={`More for ${title}`}
              title="More"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <MoreVertical aria-hidden className="w-4 h-4" />
            </button>
            {menuOpen && (
              <div
                className="absolute inset-x-0 bottom-full mb-1 bg-chino-surface border border-chino-border shadow-xl py-1 z-50"
                role="menu"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  className={`${menuItem} disabled:opacity-50`}
                  disabled={pending}
                  onClick={() => {
                    setMenuOpen(false);
                    openPlayer();
                  }}
                  role="menuitem"
                >
                  <Play aria-hidden className="w-4 h-4 shrink-0" />
                  {resumes ? RESUME : PLAY}
                </button>
                <button
                  className={menuItem}
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleWatched();
                  }}
                  role="menuitem"
                >
                  <Check aria-hidden className="w-4 h-4 shrink-0" />
                  {/* Its state, in the words of the title page's toggle. */}
                  {watchedName(watched)}
                </button>
                {onRemoveFromContinueWatching && (
                  <button
                    className={menuItem}
                    onClick={() => {
                      setMenuOpen(false);
                      onRemoveFromContinueWatching();
                    }}
                    role="menuitem"
                  >
                    <X aria-hidden className="w-4 h-4 shrink-0" />
                    {REMOVE_FROM_CONTINUE_WATCHING}
                  </button>
                )}
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
