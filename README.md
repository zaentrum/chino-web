# chino-web

The **chino** web client — the React web app of the
[zaentrum](https://github.com/zaentrum/zaentrum) self-hosted media platform.
It browses your library (movies and shows) and plays back over HLS, and is
served same-origin by your server alongside the platform API. What it shows
and does, beside the other chino apps, is specified in
[chino's specification](https://github.com/zaentrum/zaentrum/blob/main/spec/chino/README.md);
no app is the reference for another.

## Stack

- React 18 + TypeScript + Vite + Tailwind CSS + lucide-react
- OpenID Connect login via `react-oidc-context` / `oidc-client-ts`
- Static single-page app served by unprivileged Nginx
- Talks to the platform API same-origin at `/api/*` — no CORS, no separate host

## Configuration

The client is configured at build time through `VITE_*` environment variables.
Copy `.env.example` to `.env.local` and point it at **your** server:

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `VITE_OIDC_AUTHORITY` | yes | _(empty)_ | Your server's OIDC issuer / realm URL (serves `/.well-known/openid-configuration`). |
| `VITE_OIDC_CLIENT_ID` | no | `chino` | OIDC client id this app registers as. |
| `VITE_OIDC_REDIRECT_URI` | no | `window.location.origin` + `/auth/callback` | Login redirect URI. |
| `VITE_OIDC_POST_LOGOUT_REDIRECT_URI` | no | `window.location.origin` | Post-logout redirect URI. |

For a same-origin deployment you typically only set `VITE_OIDC_AUTHORITY`; the
redirect and post-logout URIs default to the origin the app is served from.

## Develop

```bash
npm ci
npm run dev
# open http://localhost:5173
```

The dev server proxies `/api/*` to `http://localhost:8080` so you can run the
client against a local instance of the platform API — see `vite.config.ts`.

## Build

```bash
npm ci
npm run build      # type-check + Vite production build → dist/
```

The build emits a static SPA in `dist/` that any web server can host.

## Design system

`@nalet/design-system` is a release's tarball in `vendor/`, which `package.json`
installs by its path and the `Dockerfile` copies before `npm ci`. The app takes
its components from `src/components/designSystem.ts` alone, which brings their
stylesheet. A newer release is taken in by putting its tarball in `vendor/` in
place of the old one, then `npm install file:vendor/<tarball>` and `npm test`.

## Docker

A two-stage `Dockerfile` builds the SPA and serves it with unprivileged Nginx
on port `8080`:

```bash
docker build -t chino-web .
docker run --rm -p 8080:8080 chino-web
# open http://localhost:8080
```

`nginx.conf` provides SPA fallback (client-side routing), aggressive caching of
hashed assets, and a `/healthz` endpoint.

## Plain http at home

The app works on a plain-http origin at a home address
([reaching it at home](https://github.com/zaentrum/zaentrum/blob/main/spec/platform/home.md#the-web-apps),
`src/lib/plainHttp.ts`): a private or link-local address (for IPv6 the unique
local addresses, `fc00::/7`, and `fe80::/10`), this device, or a name ending
in `.local` or `.localhost`. A browser offers no `crypto.subtle`
and no `crypto.randomUUID()` there, so the app brings SHA-256 (`digest` alone,
`src/lib/sha256.ts`) for the sign-in's check value and a bug report's
fingerprint, and makes identifiers from `crypto.getRandomValues()`. On https
the browser's own are used. No service worker runs on plain http. Plain http
at any other host shows **can't sign in here** and starts no sign-in.

## The picture

The player fits the title's own picture to the screen, not its coded frame
(`src/lib/pictureFit.ts`). Many files keep a whole 16:9 frame with a scope
film letterboxed inside it, the black bars part of the video. Where
`/play/info` gives a `pictureArea` - where the picture is in the frame,
`{left, top, width, height}` as fractions of it, the same for every rendition,
the union of the picture over the whole title - the picture is as large as the
screen allows and centred: on a 21:9 monitor or a phone held sideways the film
fills the width, the bars are cropped, the picture never is. A phone's notch
held sideways (the safe area's band at the sides) stays clear. Without a
`pictureArea` nothing changes: the whole frame, no zoom, no button, as before.

- **Zoom to fill** - for a title with a `pictureArea`, on a screen wider than
  tall where it changes the picture, a button beside fullscreen zooms the
  picture until it covers the screen, its edges cropped, and back. Pressed on
  a title fill crops at most a tenth of the picture's width and of its height,
  it is the browser's choice (`localStorage`, `chino:picture:fill`): every such
  title starts filled, and starts fitted where fill would crop more - a scope
  film on a 16:10 screen loses a third of its width. Pressed on such a title,
  it holds for that title alone.
- **Subtitles** - a text subtitle is laid out on what shows of the frame: 5.33 %
  of its height, 8 % of it above its bottom edge. A PGS subtitle's pictures
  move with the video; one the zoom would take off screen - a line in a cropped
  bottom bar - moves just far enough to be whole, keeping the gap its file gave
  it to the edge, and one wider than the screen is made smaller in its own
  shape. Both rise above the controls while they show. libpgs builds the
  pictures (in a worker where the browser has them) and the player draws each
  one, on a canvas just round them.

## Movies and shows apart

Where `/api/config` says `features.watchlist_kinds`, settings have the group
**watchlist** after binge watching, with **Separate movies and shows**: the
account's own choice, read and saved through `GET` and `PATCH
/api/v1/me/settings` (`watchlist_by_kind`), the same on every device it signs
in on (`src/lib/watchlistKinds.ts`). With it on, every list on the watchlist
shows its name and its own count, then **movies · 4** and **shows · 3**, a row
each from `GET /api/v1/me/watchlists/{id}?kind=movie` and `?kind=series`
asked one after the other; an opened list is split the same way. A row with
nothing in it is left out, a list with nothing in it looks as with the setting
off, and a row that couldn't load says so and is tried again by itself.

The browser keeps a copy of each account's last answer, by the account's
subject (`localStorage`, `chino:watchlistByKind:<subject>`), so the watchlist
and settings are drawn with it at once while the choice is read again, and
follow the answer where it differs; where the read fails, or takes longer
than ten seconds, the copy stays and works. Every tab of the account follows a
save made in another. The copy goes at a sign-out and once the account is
deleted, and a tab still open on that account writes it no more. A tab reads
and saves only for the account it was loaded for, so one person's choice is
never shown, kept or sent as another's. Without the feature nothing is read, and lists are drawn
whole.

## Rows of home

Where `/api/config` says `features.home_rows`, settings have the group **home
rows**, after watchlist, with one switch for each row
of home: **continue watching**, **next up**, **recently added movies**,
**recently added shows** and **top rated**, all on at first. The account keeps
the rows that are switched off as `home_rows_hidden` (the ids
`continue-watching`, `next-up`, `recently-added-movies`,
`recently-added-shows`, `top-rated`): `GET /api/v1/me/settings` answers the
list, and a switch sends only its row, `PATCH` with `{"home_rows_hidden":
{"add": [...], "remove": [...]}}`, one request at a time and in the order of
the changes (`src/lib/homeRows.ts`). A switch changes at once and home follows
without a reload; the server's answer is the saved choice, and after a failed
save the switches and home go back to it, with "Couldn't save the setting.".
The choice is read again as settings or home open and as the app comes back to
the front. Home leaves out a row that is switched off, as it does a row with
nothing in it; the hero stays, and with the hero gone and every row that has
titles switched off home says "nothing on home" with **manage home**, which
opens settings at the group. The browser keeps a copy of the last answer by the
account's subject (`chino:homeRowsHidden:<subject>`), forgotten at a sign-out
and once the account is deleted. Without the feature the group is left out and
every row shows.

## A person's own devices

Where `/api/config` says `features.devices`, this browser is one of the
person's devices
([contract](https://github.com/zaentrum/zaentrum/blob/main/spec/portal/people.md),
section A person's own devices; chino's specification, section 14.7):

- **The connection.** `POST /api/v1/me/devices/connect` stays open while the
  app is signed in and a tab of it is in front or plays
  (`src/lib/deviceConnection.ts`). It carries the catalog's events, so
  `GET /api/v1/events` isn't asked then. One that was cut is opened again after
  1, 2, 4 and then every 8 seconds, and only one that stood for a minute starts
  at 1 again; after a refusal the app waits what `Retry-After` says, five
  minutes at most, or a minute, and the catalog's events come from their own
  route meanwhile. A 401 gets a new bearer and one more try at once.
- **One for all tabs.** The browser is one device, whatever its tabs
  (`src/lib/deviceTabs.ts`). One tab holds the connection and passes what it
  hears on over a `BroadcastChannel`, so no lock is needed and plain http works
  as https does. A tab that wants the connection asks who holds it and takes it
  where none answers; the holder says so as its page goes. A holder that
  answers no more is replaced after about six seconds, and a tab behind others
  with nothing playing lets go after a minute. Where the server gave the place
  to another browser with the same installation, this one connects again once
  it is looked at anew.
- **Asks.** What another device asks of this one (play, pause, seek, back,
  forward, skip, next, previous, audio, subtitles, volume, stop) is done by the
  tab whose player plays, with the same controls as its own buttons
  (`src/lib/deviceAsks.ts`), and answered by that tab. The player shows its
  controls with who asked, or "from another device" for a sender without a
  name; a key, a tap or a click in the player takes that line away. A browser
  that refuses to start sound without a click answers `needs_click` and stays
  as it was. An ask older than the server allows is never carried out.
- **The beat** also says the length, the speed, the tracks, the volume and the
  part on screen, and goes at every change.
- **Show on my other devices**, in settings' group **devices**, is this
  browser's own (`chino:devicesShown`), on at first.

Zap reports nothing of this and takes no asks. A title that the browser plays
itself, without hls.js, names its audio only where `/play/info` does. Without
the feature nothing is connected and the beat says what it said before.

### The bar and the list

While a title plays or is paused on another of the person's devices, every page
but the player and zap has a bar at its foot (`src/components/DeviceBar.tsx`):
the title, what it does and where ("playing on Living Room TV"), a thin line for
how far it is, **devices**, and **play or pause**. It is about the device that
began last, or the one the person turned it to in the list; that choice ends
when the chosen device leaves.

- **The list.** **devices** opens it: this browser, the bar's device, then the
  others by name. A row that plays another title turns the bar to it; the other
  rows are no buttons.
- **Over page loads.** Every way to another page loads the app anew, so the next
  page draws the bar at once from what the tab last knew (`chino:deviceBar`, the
  same account, at most 10 seconds old) until the connection says what is so.
- **A press** is sent once, to the device the button showed as the press began.
  After 3 seconds without an answer a banner says the device doesn't answer;
  `cannot_play` and `needs_click` have words of their own, `not_now` and too
  many asks none. The banner goes with any word of the device newer than the
  press.
- **No connection.** A device the server has no connection to reads "no
  connection to …", its button off and its line where it was. While this browser
  has no connection the bar goes after 10 seconds.

## What the server's addons add

Where `/api/config` says `features.extensions`, the app asks portal-api which
contributions the server's addons add for the person
([addons in the apps](https://github.com/zaentrum/zaentrum/blob/main/spec/chino/addons.md),
19.8): `GET /api/portal/contributions/chino?schema=1`, with the highest schema
the app knows, the person's bearer and their languages
(`src/lib/contributions.ts`). It asks once the person is signed in, when the
tab is shown again and every five minutes while it is shown. A contribution
whose slot or template the app doesn't know is left out whole, a field it
doesn't know is ignored, and of each slot it keeps as many as schema 1 shows of
all addons: two groups in search, three sections on a title's page, four
pages. Without the feature nothing is asked and nothing shows.

The browser keeps the list of the account, by its subject, with its tag
(`localStorage`, `chino:contributions:<subject>`): it is drawn at once while
the list is asked again with `If-None-Match`, a `304` keeps it and an answer
replaces it. Keeping one account's list drops any other's, a sign-out and an
account deleted drop it at once, in every tab, and a tab reads only for the
account it was loaded for, and keeps or drops a copy only while the browser's
own sign-in is still that account. A server that no longer offers the list
has its copy dropped. While the server can't be reached nothing shows,
and the copy waits for the next answer; a read the server answered with an
error keeps what shows. Nothing of a contribution's content is kept.

A contribution's content is drawn with one of five templates (19.6,
`src/components/addons/`): `cards`, one line of cards scrolling sideways;
`facts`, a label over each value; `rows`, a page of titled rows of cards;
`list`, a page of rows, each with its status, how long ago and its menu; and
`detail`, a page for one thing. They are built from chino's own card and row
and the design system's badge, status, buttons, action menu and empty states,
under a heading of the addon's name and the contribution's title. The place
that shows a content asks for it when it opens
(`GET /api/portal/contributions/chino/{addon}/{key}`, with the values the
place hands over) and keeps it while it shows (`src/lib/contributionContent.ts`).
Every text is drawn as text, cut at its field's limit with "…"; a picture comes
from the address portal-api sealed for the addon
(`/api/portal/contributions/chino/{addon}/pictures/{seal}`) and from nowhere
else, and without one the card shows the stand-in for a title without
artwork. What a card or a row opens, and an action's values, are taken only
in the shapes the chapter allows, and an entry with another is left out. Every
text follows the browser's text size. A row's menu takes its keys itself: the
arrows, Home and End move in it, Escape closes it, and Tab or the focus going
elsewhere closes it; one is open at a time. A group in search and a section
on a title's page show nothing until they have something; a page shows
nothing for 0.4 seconds, then grey blocks,
then its content, *nothing here yet* with the addon's sentence, or *couldn't
load this page* with *try again*. Where a card or a row leads and what an
action does are the slots' (19.C11 to 19.C14). The harness shows each template
([harness/README.md](harness/README.md)).

Search places a group for each contribution to `search.group`, two at the
most, after the library's own results: under the titles and cast & crew, and
where the library found nothing under its heading and before an addon's
buttons (19.5.1, `src/lib/searchGroups.ts`, `components/addons/SearchGroups.tsx`).
A group is asked with the words of the library's search, from the second
character on, a quarter of a second after the last key, and never holds the
library's results back: it shows when it is answered, one line of up to 20
cards as wide as the library's posters, and is left out with its heading
where it holds nothing, failed or wasn't answered within 3 seconds. New words
drop the group of the words before at once. A screen reader hears it once the
library's search is done: its heading and how many it holds, "Sample addon ·
open titles, 3 results", once for the words, not again when the library
searches again for them. A card opens nothing yet: where it leads is 19.C11's.
The harness shows the search page on a stand-in catalog
(`/search?q=el`, `/search?q=hero`).

A title's page places a section for each contribution to `title.section`,
three at the most, after "More like this", or last on the page where the
title has none (19.5.2, `src/lib/titleSections.ts`,
`components/addons/TitleSections.tsx`): lines of facts, or a row of cards as a
row of the page. The sections are asked once the page's own parts show, the
title and "More like this" answered - a read of the row the page stopped to
ask again is no answer (`src/lib/similarItems.ts`) - and again only for
another title or another list: a read of the title again, as the catalog
changes, keeps the page and its sections as they are. They are asked with
the title's catalog id alone; portal-api
reads its kind and its TMDB id from the catalog, and answers a section that
takes an identity the title lacks with nothing, without asking the addon. An
episode's page is its show's, and so are its sections. A section with nothing
in it, one that failed and one gone are left out with their heading; nothing
of an addon joins the row of actions or the player. The harness shows the
title's page (`/i/demo-sintel`, `/i/demo-pioneer-one`, `/i/demo-coffee-run`).

## Playback telemetry

The player batches what happens while it plays and posts it to the platform
API's `POST /api/v1/play/events`, `{"sessionId", "events": [{"ts", "kind",
"itemId", "payload"}]}`: every 30 seconds when there is something to send, and
when the page goes (`sendBeacon`, with the stream token). A session is one
player mount. The server logs each event and counts it; chino-api's README
lists the metrics. An extra (a trailer) sends one `trailer_play` and nothing
else.

Besides `mount`, `play`, `pause`, `waiting`, `stall_recover`, `quality_switch`,
`audio_switch`, `media_error`, `hls_fatal`, `circuit_breaker`, the `fault_*`
recoveries, `retry`, `tab_resume_reload`, `skip_segment`, `binge_*`,
`mark_watched` and `playback_rate_change`, five kinds measure how playback goes
(`src/lib/qoe.ts`), the baseline the live rungs of
[ADR-0013](https://github.com/zaentrum/zaentrum/blob/main/docs/adr/0013-live-rungs-safety-net.md)
are judged against:

| Kind | Sent | Payload |
| --- | --- | --- |
| `first_frame` | once per attempt (the mount, or Try again), when the video presents its first frame (its frame callback; without one, the playhead's first move) | `startup_ms` from the mount or Try again, `request_ms` from the master playlist's request, `sources` asked for, `mode` (`packaged`, `passthrough`, `remux`, `transcode`), `height` and `bitrate` of the rendition, `resume` (started at 1 s or later), `start_bucket`, `hidden` (the page was hidden meanwhile), `click_to_play` (autoplay refused, the viewer pressed play first), `via`, `attempt` |
| `startup_timeout` | no frame after 20 s of the page visible, as before | `attempt`, `lastDetails`, `status`, and `phase` (`request`: no stream token; `playlist`; `init`; `first_segment`; `decode`: the segments in, no frame), `mode`, `sources`, the fetch under way: `seg_kind`, `seg_loaded` (bytes in), `seg_total` (its size, when the server said it), `seg_load_ms`, `seg_ttfb_ms`, `height`, `bitrate` |
| `rebuffer` | a stall that began mid-play ends - not the start, not the wait after a seek or a quality switch | `duration_ms`, `position`, `cause` (`waiting`; `stuck`: the playhead stood still unannounced; `pause`: the browser paused with nothing buffered), `end` (`playing`, `pause`, `hidden`, `exit`, `error`), `seeked`, `mode`, the fetch under way when it began (`seg_*`) |
| `bandwidth` | at the first frame, then at most every 30 s while playing | `bps` (hls.js's estimate), the last video segment's `frag_bytes`, `frag_duration_ms`, `frag_load_ms`, `frag_ttfb_ms`, `height`, `trigger` |
| `level_switch` | the rendition on screen changes | `from_height`, `from_bitrate`, `to_height`, `to_bitrate`, `manual` (the viewer's pick in the quality menu), `mode` |

- A session sends at most 10 `first_frame`, 100 `rebuffer`, 100 `level_switch`
  and 1000 `bandwidth`.
- What this adds to a play: two events at the start, and about 120 an hour
  while it plays (a `bandwidth` every 30 s), more with stalls and rung
  switches. The 30-second flush then has something to send nearly every time:
  about two requests a minute per viewer playing, where a smooth play sent few.
- Where the browser plays HLS itself (Safari without Media Source
  Extensions) there is no bandwidth estimate and no bitrate: no `bandwidth`
  events, heights only, and `phase` is `playlist` until the metadata,
  `first_segment` after.

## Layout

```
index.html            Vite entry / document head
src/main.tsx          React mount
src/App.tsx           app shell
src/auth/             OIDC config + authenticated fetch
src/components/        UI components (shared + product sections)
src/hooks/            data-fetching + playback hooks
src/lib/              client utilities
src/imports/          brand pictogram + wordmark SVGs
vendor/               the design system's release
tailwind.config.ts    design tokens
vite.config.ts        dev proxy + build config
Dockerfile            node build → nginx serve
nginx.conf            SPA fallback + healthz + cache
```

## License

[MPL-2.0](./LICENSE).
