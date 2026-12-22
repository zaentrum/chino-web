// The words and the look of the chrome on the Settings and Watchlist pages
// and the player's start button: headings, section titles and buttons in the
// design system's mono face, lowercase in every language - names inside keep
// their case; field labels, hints and messages stay in the body face. Pure:
// chromeWords.test.ts runs it under node --test.

/** A page's heading: mono, lowercase. */
export const PAGE_HEADING = 'font-mono text-3xl md:text-4xl font-semibold text-chino-fg mb-6';

/** A group's card (docs/chino, settings 16.3.1; 16.C1): the design system's
 *  card, square, on the raised surface with a hairline border, its name as
 *  the title in its head - mono, lowercase - over a hairline. */
export const CARD = 'bg-chino-surface border border-chino-border';
export const CARD_HEAD = 'px-4 py-3 border-b border-chino-border';
export const CARD_TITLE = 'm-0 font-mono font-semibold text-[0.8125rem] tracking-[0.01em] text-chino-fg';

/** The design system's select: the box on the recessed surface with the
 *  control's border, its choice in the mono face, the chevron in blue at its
 *  end; 42 px high on a phone, 34 px from a computer's width on. */
export const SELECT_LOOK = {
  box: 'relative inline-flex items-center w-full sm:w-72 bg-chino-bg-2 border border-[#646C7A] focus-within:border-chino-accent focus-within:shadow-[inset_0_0_0_1px_theme(colors.chino.accent)]',
  control: 'appearance-none w-full h-[2.625rem] md:h-[2.125rem] pl-3 pr-9 bg-transparent border-0 outline-none font-mono text-[0.8125rem] text-chino-fg cursor-pointer',
  chevron: 'pointer-events-none absolute right-3 w-4 h-4 text-chino-accent',
} as const;

/** A quiet button on a page: the raised surface, square, its words mono. */
export const QUIET_BUTTON = 'inline-flex items-center gap-2 px-4 py-2 bg-chino-surface-2 hover:bg-chino-border-2 font-mono text-sm text-chino-text';

/** The Settings page's chrome: its heading and its groups' names, in their
 *  order (docs/chino, settings 16.9; 16.C1); the watchlist's is
 *  BY_KIND_GROUP (lib/watchlistKinds.ts), the addons' after feedback
 *  (19.10). */
export const SETTINGS_WORDS = {
  heading: 'settings',
  language: 'language',
  binge: 'binge watching',
  feedback: 'feedback',
  reportBug: 'report a bug',
  /** What the server's addons add (docs/chino, addons in the apps, 19.10). */
  addons: 'addons',
  /** The page's last group, the app's version in it (16.4.6). */
  about: 'about',
  reset: 'reset to defaults',
} as const;

/** The settings' names, in the body face as a field's label is (16.9). */
export const SETTINGS_LABELS = {
  audio: 'Audio',
  subtitles: 'Subtitles',
  countdown: 'Countdown',
  version: 'Version',
} as const;

/** Settings' hints under a field, in the body face: sentence case - the
 *  player's cards named as they read, never capitalised as names - and in
 *  words for every device, nothing to "click". */
export const SETTINGS_HINTS = {
  /** Under "Auto-skip intros": the intro the player's "Skip Intro" skips,
   *  on another episode of the same show started within hours of the last
   *  (settings.ts, isBingeContinuation) - the first one still shows it. */
  autoSkipIntro: 'Skips the intro on every episode after the first one you watch in a row.',
  /** Under "Auto-play next episode". Off, the credits' "Up next" card
   *  stays, its "Play now" without a countdown. */
  autoPlayNext: 'Starts the next episode when the credits roll. Off, the up next card waits until you play it.',
  /** Under "Countdown": what the player counts down for on the web - the
   *  intro it skips and the next episode it starts (16.4.2; the recap comes
   *  with the player's 11.C20). */
  countdown: 'Seconds the player counts down before it skips the intro or starts the next episode.',
  /** feedback's line (16.4.5): who receives a report, and what goes with it. */
  feedback: 'Reports go to the people who run this server, with details of the app and the device. Crashes and playback failures are reported on their own.',
} as const;

/** The Watchlist page's chrome. */
export const WATCHLIST_WORDS = {
  heading: 'watchlist',
  /** The button at the end of the heading's line, the dialog it opens and
   *  that dialog's emphasized button (docs/chino, watchlist 8.7.1; 8.C4). */
  createList: 'create list',
  /** The dialog's field. */
  name: 'Name',
  cancel: 'cancel',
} as const;

/** A touch target of 48 px at least (2.1: everything that can be touched
 *  answers on 48 dp), drawn by nothing: an ::after centred on the control,
 *  as the dialog's close button has it. The control must be `relative`. */
export const HIT_48 =
  "after:absolute after:content-[''] after:min-w-full after:w-12 after:h-12 after:left-1/2 after:top-1/2 after:-translate-x-1/2 after:-translate-y-1/2";

/** The shape of the design system's button at its large size on a phone,
 *  42 px high, and at its medium size from a computer's width on, 34 px:
 *  square, its words in the mono face. Its look is BUTTON_LOOK's
 *  (addons/AddonParts.tsx). */
export const BUTTON_LG_MD =
  'relative inline-flex items-center justify-center gap-2 h-[2.625rem] md:h-[2.125rem] px-6 md:px-4 border font-mono font-semibold text-sm md:text-[0.8125rem] whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-chino-cyan aria-busy:cursor-progress ' +
  HIT_48;

/** The design system's dialog: its close button, for screen readers. */
export const DIALOG_WORDS = {
  close: 'close',
} as const;

/** A title's kind as a viewer reads it - the grid's and the nav's word: a
 *  "show" where the catalogue says series, a "movie"; another kind as the
 *  catalogue names it. Lowercase, for the badge's mono face. */
export function kindWord(type: string): string {
  const kind = type.trim().toLowerCase();
  return kind === 'series' ? 'show' : kind;
}

/** The kind's badge on a title's page, beside its year and rating: one
 *  word, chrome - small, in the mono face, written lowercase rather than
 *  capitalised by CSS - in a thin square frame on a slightly lighter
 *  panel, never a see-through one over the backdrop; it never wraps. */
export const KIND_BADGE =
  'px-1.5 py-0.5 border border-chino-border-2 bg-chino-surface-2 text-chino-muted font-mono text-xs tracking-wide whitespace-nowrap';

/** A row's way to all of it - the Home rails', the Watchlist's shelves'
 *  "see all", the tile at the row's end and nowhere else (docs/chino, home
 *  4.C15; watchlist 8.C3): one word, chrome, lowercase in the mono face,
 *  never "See all". */
export const SEE_ALL = 'see all';

/** Its words' look. */
export const SEE_ALL_LOOK = 'font-mono text-sm';

/** Home's rows, in their order (docs/chino, home 4.6.2, 4.9; 4.C10):
 *  lowercase, in the mono face of a row's heading. */
export const HOME_ROWS = {
  continueWatching: 'continue watching',
  nextUp: 'next up',
  recentMovies: 'recently added movies',
  recentShows: 'recently added shows',
  topRated: 'top rated',
} as const;

/** The headings of movies and shows (docs/chino, browse 5.11; 5.C6): the
 *  views' names, lowercase, as a page's heading. */
export const BROWSE_HEADINGS = {
  movie: 'movies',
  series: 'shows',
} as const;

/** Their look: as before, 36 px and bold in the mono face, as the phone
 *  app and the TV app have it; which size and weight every page heading
 *  takes waits for docs/chino, the frame, 2.C18. */
export const BROWSE_HEADING = 'font-mono text-4xl font-bold text-white mb-6';

/** The grid of movies and shows: three posters to a line on a phone held
 *  upright (docs/chino, browse 5.4.1; 5.C10), and from 640 px as many as
 *  fit at 190 px. */
export const BROWSE_GRID = 'grid grid-cols-3 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4';

/** The filter bar of movies and shows (docs/chino, browse 5.11; 5.C1). Its
 *  other words are the design system's own: clear all, filters, clear genres
 *  and "2 chosen". */
export const BROWSE_WORDS = {
  search: { movie: 'search movies', series: 'search shows' },
  genres: 'genres',
  any: 'any',
  decade: 'decade',
  all: 'all',
  /** decade's choices after "all" (lib/browse.ts holds their years). */
  decades: ['2020s', '2010s', '2000s', '1990s', '1980s', 'before 1980'],
  sort: 'sort',
  sorts: { title: 'title', newest: 'newest added', rating: 'rating', year: 'year (newest)' },
  /** The count's "9 of 10". */
  of: 'of',
} as const;

/** A part of a list split by kind, "movies · 4", under the list's own
 *  heading (docs/chino, watchlist 8.8.1): mono, lowercase, quieter. */
export const PART_HEADING = 'font-mono text-lg text-chino-text';

/** The button that starts a title the browser wouldn't start by itself:
 *  "play" - never "click", which a touch screen has none of. */
export const START_PLAYBACK = 'play';

/** Its look: the one emphasized action, solid blue with its words dark, in
 *  the mono face, at the title row's height - over the picture, on no
 *  see-through wash. */
export const START_PLAYBACK_BUTTON =
  'inline-flex items-center gap-2 h-12 px-5 bg-chino-accent text-chino-bg font-mono font-medium shadow-xl';

/** The button that brings the sound back where the browser started a
 *  title muted (the player, a Zap card): "unmute" - a word for a mouse, a
 *  touch and a key alike, never "tap" or "click". */
export const UNMUTE = 'unmute';

/** Its words: chrome, in the mono face. */
export const UNMUTE_LOOK = 'font-mono text-sm';

/** A "details" disclosure under a couldn't-load screen's reason: in the
 *  muted grey of labels and details (at least 4.5:1 on the canvas and on
 *  every surface, at 12 px). */
export const DETAILS_DISCLOSURE = 'relative text-xs text-chino-muted';

/** What it opens in a centred block: under its summary, centred on it,
 *  taking no room of its own - so opening it never moves the block. */
export const DETAILS_BODY =
  'absolute top-full left-1/2 -translate-x-1/2 mt-1 w-max max-w-[min(28rem,calc(100vw-2rem))] font-mono text-center';

/** What it opens in a block aligned at the start (the search page's): under
 *  its summary, in the flow, from the same left edge - centred on a summary
 *  as narrow as "details", it would start left of the page and be cut off. */
export const DETAILS_BODY_START = 'mt-1 font-mono text-left';

/** Where a "details" disclosure sits: in a centred block, or at the start
 *  of one aligned left. */
export type DetailsAlign = 'center' | 'start';

/** What a "details" disclosure opens, for the block it sits in. */
export function detailsBody(align: DetailsAlign): string {
  return align === 'start' ? DETAILS_BODY_START : DETAILS_BODY;
}
