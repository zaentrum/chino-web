# The harness: what the server's addons add

The templates of addons
([addons in the apps](https://github.com/zaentrum/zaentrum/blob/main/spec/chino/addons.md),
19.6 and 19.12) in a real browser, with the app's own components, hooks and
styles, and no sign-in service, chino-api or portal-api to run:

```sh
npx vite --config harness/vite.config.ts      # http://localhost:5180/
```

| Address | What |
|---|---|
| `/` | every view and state, as links |
| `?view=cards&kept=1` | a group in search (`&words=el`) and a section of cards on a title's page (`&title=demo-sintel`) |
| `?view=facts&kept=1` | a section of facts on a title's page (`&title=demo-pioneer-one` for a series) |
| `?view=rows&kept=1` | a page with rows of cards |
| `?view=list&kept=1` | a page with a list; without `kept=1`, nothing in it |
| `?view=detail&kept=1` | a page for one thing (`&kind=series&id=8` for a series) |

The app's own pages that place them, with the app's frame, on a stand-in
catalog (`standin-catalog.mjs`, the reference demo's open titles):

| Address | What |
|---|---|
| `/search?q=el` | search: the library's titles, then the groups of the server's addons (19.5.1) |
| `/search?q=hero` | search where the library holds nothing: its heading, then the groups; no buttons of `search.empty`, as the sample adds a group to search (19.C22) |
| `/search?q=hero&list=none` | the same on a server where no addon adds a group to search: the heading, then the buttons of `search.empty` |
| `/i/demo-sintel` | a movie's page: "More like this", then the sections of the server's addons (19.5.2) |
| `/i/demo-pioneer-one` | a series' page without "More like this": its episodes, then the sections, last on the page |
| `/i/demo-coffee-run` | a title the catalog holds no TMDB id for: the sample's sections take one, and none shows |
| `/movies`, `/shows`, `/watchlist`, `/zap` | a view at its own address, in the frame (2.C6); the stand-in catalog answers none of their lists |
| `/settings` | settings, further down: the group **addons**, with the sample by its name and what it adds (19.10); `list=none`, none |
| `/addon/sample/discover` | an addon's page with rows of cards, in the frame (19.5.3); the avatar's menu lists the pages (19.5.5) |
| `/addon/sample/kept` | an addon's page with a list |
| `/addon/sample/title?id=3&kind=movie` | a page for one thing, with the values that opened it (19.5.4), and its action **keep** (19.7) |
| `/addon/sample/kept?kept=1` | the list, three titles kept: each row's menu has **let go**, which asks first |
| `/addon/sample/kept?progress=play` | the list, all eight titles kept, each on its way in a state of its own (19.C21): it reads itself again every 5 seconds, each read answered by the next recording, then every 30 once only what waits and what failed is left |
| `/addon/sample/title?id=3&kind=movie&progress=play` | a page for one thing on its way: the bar moves, then the title is ready and the page reads no more |
| `/addon/sample/title?id=1&kind=movie&progress=start` | `id=1` a share not known (the small loader), `id=2` stalled (grey, every 30 seconds), `id=4` failed (red, read no more), `kind=series&id=8` a show partly there |
| `/addon/sample/kept?progress=facts-admin` | four requests as an admin's answer had them: a series on its way with a failed count, a film whose client stopped reporting with its last report, a series with a failed count of 0, a request with no progress; each row's names and how many more asked |
| `/addon/sample/kept?progress=facts-person` | the same four as a person's answer had them: no names, no "more" |
| `/addon/sample/title?id=11&kind=movie&progress=facts-admin` | the film that stopped reporting; `id=12&kind=series` the series with a part failed |
| `/addon/sample/discover?list=discover-off` | the page an admin switched off: the list is read without it, and the app goes back one step (19.12) |
| `/addon/sample/gone` | a page the list doesn't name: the app goes back one step |
| `/search?q=sin` | the bell in the header, as on each of these pages: the person's notices (19.5.6). Two open the sample's page for one thing, under **open page**; one about a library title names it too, and opens the title; one has a link, one leads nowhere |
| `/search?q=sin&list=title-off` | the bell, with the page for one thing switched off: a notice that opens it shows nothing of where it leads, and opening it only marks it read |

On these pages `state=` plays the states of the groups, the sections and the
pages as it does of the templates, and `state=catalog-down` a search the
catalog couldn't answer. On an addon's page a card or a row leads where its
open says, as in the app: a library title to its page, a page for one thing
to its page. `list=discover-off` answers the list recorded after the page
`discover` was switched off, and `list=none` the list recorded after every
contribution of the sample was switched off. On an addon's page an action is sent as the app
sends it, and answered as recorded for its route and its values: a keep taken
answers the next reads as `kept=1` does, a let go taken as without it.
`action=` answers it in another way: `slow` (as recorded, three seconds late,
so the button rests), `refused` (409), `too-many` (429), `gone` (404),
`failed` (502), `timeout` (504), `unreachable` (the connection closed),
`hang` (no answer, ever: the app stops it after 15 seconds), `signed-out`
(401 for the token the page started with: the stand-in renews the sign-in,
whose new token reaches the page a render later, as react-oidc-context's
does, and the app sends the action once more, with that token) and
`signed-out-same` (401 for every token, and the renewal comes back with the
token it had: the app sends nothing more and, after 15 seconds, says the
addon didn't answer) and `renewal-unreachable` (as `signed-out`, but the
stand-in's first renewal can't reach the sign-in service: the app says the
addon didn't answer, and the next press renews the sign-in again).
`progress=` answers the list and the page for one thing from the recordings
with all eight titles kept: `play` one after the other, as a page that reads
again saw them, and the last again after them; `start`, `moving`,
`sintel-ready` or `waiting` that one alone.
`strict=0`, on any page, draws it without
React's StrictMode, whose effects run twice in development, so a page asks as
a build does.

`kept=1` answers as portal-api did once three titles were kept. `state=`
plays the other states: `loading` (no answer, ever), `unreachable` (the
connection closed), `failed` (502, the addon didn't answer), `gone` (404),
`empty`, `long` (every text as long as its field takes, cut by portal-api with
"…") and `nopicture` (no picture, one of another host's, and one that isn't
there). On the views of `/`, what a card or a row opens and the action a
button would run are said at the foot of the page: they are the slots' to do. `HARNESS_PORT` moves the
page off its port.

`oidc-stub.tsx` stands in for `react-oidc-context`: one account, signed in,
and kept as the browser's sign-in, as oidc-client-ts keeps it, so the list is
kept for it.
`recorded-portal.mjs` answers `/api/config` with `features.extensions`, and
`/api/portal` from `recorded/`. `standin-catalog.mjs` answers what the app's
pages ask of chino-api: the search, a title, its episodes, the titles of its
kind that share a genre with it, empty lists of the person's own,
the buttons of `search.empty` from `recorded/slots-search-empty.json`,
each address on the portal's origin as its path, as the app and the portal
share one origin on a platform, and the person's notices from
`recorded/notices.json`, as chino-api passes them on, with a read, read all
and a delete kept until the harness stops. With `PORTAL` set, `/api/portal`
goes to that portal-api instead, and the buttons and the notices too, so the
page reads the list, the contents, the pictures and the notices of a running
one:

```sh
PORTAL=http://localhost:8080 npx vite --config harness/vite.config.ts
```

## The design system's components

`/design-system.html` shows the filter bar, the multi select and the select of
`@nalet/design-system` in the app's theme, with made-up values, taken as the
app takes them (`src/components/designSystem.ts`); the values that are set are
listed under them. `?screen=touch` draws the sizes of a screen made for touch.
The app has one theme, the dark one. Movies and shows draw the filter bar
(`src/components/BrowseFilters.tsx`); this page shows the three components by
themselves, and is in no build.

## What `recorded/` holds

What portal-api answered the web with the
[sample addon](https://github.com/zaentrum/sample-addon) installed and its
contributions approved. The tests in `src/lib` and the harness read them. Each
file is one answer: the request, the status, the headers the web reads
(`etag`, `content-type`, `cache-control`) and the body, as it came. The
pictures' addresses are sealed for the account that recorded them and hold
for a day; the harness answers them from `recorded/pictures/`, the sample's
own posters (MPL-2.0), by `recorded/pictures.json`.

| File | What |
|---|---|
| `list.json` | `GET /api/portal/contributions/chino?schema=1`: the sample's six contributions, a group in search, two sections on a title's page, two pages and a page for one thing, with the list's tag |
| `list-unchanged.json` | the same, asked again with `If-None-Match`: `304` |
| `list-none.json` | the list after an admin switched every contribution of the sample off: none, and settings have no group **addons**; `record.mjs` switches each on again after |
| `find-sintel.json`, `find-el.json`, `find-none.json` | the group in search, for "sin", "el" and words it finds nothing for |
| `find-hero.json` | the group for "hero", which the stand-in catalog's library holds nothing for |
| `slots-search-empty.json` | `GET /api/portal/slots/search.empty`: the sample's button where a search found nothing, which chino-api passes on |
| `about-sintel.json`, `about-series.json`, `about-unknown.json` | the section of facts, for a movie, a series, and a title the sample doesn't know (no facts) |
| `about-no-title.json` | the same for a title the catalog doesn't hold: `404` |
| `more-sintel.json`, `more-series.json` | the section of cards, for a movie and a series |
| `about-no-tmdb.json`, `more-no-tmdb.json` | both sections for a title the catalog holds no TMDB id for: portal-api asks the sample nothing and answers them empty |
| `discover.json` | the page with rows: two rows, one card with a badge |
| `kept-empty.json` | the page with a list, nothing kept: no rows, and the addon's sentence |
| `title-sintel.json`, `title-series.json` | the page for one thing, with the action **keep** |
| `title-failed.json` | the page for one thing the sample can't answer: `502` |
| `title-bad-value.json` | a value the page doesn't take: `400` |
| `no-such.json` | a contribution the person doesn't have: `404` |
| `list-discover-off.json`, `discover-off.json` | the list after an admin switched the page `discover` off, without it, and the page's read then: `404`; `record.mjs` switches it on again after |
| `notices.json` | `GET /api/portal/me/notices`: five notices the sample's service account posted (below): two that open its page for one thing, Sintel's and Pioneer One's, one about the library's Sintel that names that page too, one with a link on this server, and one that leads nowhere |
| `list-title-off.json` | the list after an admin switched the page for one thing `title` off, without it; `record.mjs` switches it on again after |
| `keep-sintel.json`, `keep-tears.json`, `keep-series.json` | the action **keep**, three times: its toast |
| `keep-bad-value.json`, `keep-refused.json` | the action with a value of the wrong kind (`400`) and one the sample refuses (`409`) |
| `keep-no-such-action.json` | an action the page doesn't declare: `404` |
| `kept.json` | the list, three titles kept: each with its status, its time and **let go** |
| `title-sintel-kept.json`, `find-sintel-kept.json`, `about-sintel-kept.json` | what keeping changed: a status and **let go**, a badge, a fact with a time |
| `let-go-sintel.json`, `let-go-tears.json`, `let-go-series.json` | the action **let go**, three times: its toast |
| `kept-progress.json`, `kept-progress-moving.json`, `kept-progress-sintel-ready.json`, `kept-progress-waiting.json` | the list with all eight titles kept, recorded with zaentrum/sample-addon#11 and zaentrum/zaentrum-portal#45 (19.C21): 5 seconds on - Sintel's share known, Big Buck Bunny's not, Elephants Dream stalled, Tears of Steel failed, Pioneer One partly there, the others kept - then 20 seconds on, once Sintel was ready (195), and once only what waits and what failed was left (375) |
| `title-progress-sintel.json`, `-sintel-moving`, `-sintel-ready`, `-bunny`, `-dream`, `-tears`, `-series` | the page for one thing of each of them, 5 seconds on; Sintel's also 20 and 195 seconds on |
| `facts-admin-list.json`, `facts-person-list.json`, `facts-all-title-no-report.json`, `facts-all-title-some-failed.json` | written by hand, in the shape portal-api passes on (invented titles and names): a list of four requests as an admin's and as a person's answer has them, and the page for one thing of the first two; not recorded by `record.mjs` |
| `let-go-too-many.json` | an action past ten in a minute: `429`, with `Retry-After` |

## Recording them again

portal-api and the sample addon run locally, against a throwaway Postgres;
portal-api reads a title for a section at a catalog, here any stand-in that
answers `GET /api/v1/items/{id}` with `{"id", "type", "externalIds": {"tmdb"}}`
for `demo-sintel` (a movie, TMDB 45745), `demo-pioneer-one` (a series, 33050),
`demo-coffee-run` (a movie without a TMDB id) and `demo-unknown` (a movie the
sample doesn't know), and 404 for any other.
`standin-catalog.mjs`, run by itself, is one (`PORT=8082 node harness/standin-catalog.mjs`).
Without `OIDC_ISSUER` portal-api checks no sign-in, and every caller is the
same admin:

```sh
openssl ecparam -name prime256v1 -genkey -noout -out pass-key.pem   # the key portal-api signs passes with
(cd sample-addon && PORT=8081 ADDON_KEY=sample PORTAL_API_URL=http://localhost:8080 go run .)
(cd zaentrum-portal/server && PORT=8080 PG_URL='postgres://localhost:5432/portal' \
  PORTAL_PASS_KEY_FILE=$PWD/pass-key.pem PORTAL_KATALOG_API_URL=http://localhost:8082 go run ./cmd/server)
# install the sample: the check, then the install that approves what the check listed
curl -s -X POST localhost:8080/api/portal/addons -d '{"proxyUrl":"http://localhost:8081","dryRun":true}'   # its manifestSha256
curl -s -X POST localhost:8080/api/portal/addons \
  -d '{"proxyUrl":"http://localhost:8081","approveContributions":true,"manifestSha256":"<the check'"'"'s>"}'
PORTAL=http://localhost:8080 node harness/record.mjs
```

`ONLY=find-hero,slots-search-empty` records those answers alone, and adds
their pictures to the ones kept.

A notice that opens a page is posted by the addon's service account alone
(`POST /api/portal/notices`), which takes a portal-api that checks sign-ins.
So the notices were posted through a second portal-api on the same Postgres,
`OIDC_ISSUER` set to a local stand-in sign-in service, with a token of the
client `sample`, its service-account user and the role `zaentrum-addon`, to
the subject every caller of the first one is, `anonymous`:

```sh
curl -s -X POST localhost:8083/api/portal/notices -H "Authorization: Bearer $SAMPLE_TOKEN" \
  -d '{"sub":"anonymous","title":"Sintel, an open film","body":"…","open":{"key":"title","with":{"kind":"movie","id":"3"}}}'
ONLY=notices,list-title-off PORTAL=http://localhost:8080 node harness/record.mjs
```

The sample keeps what a person kept in memory: `record.mjs` lets go of what
an earlier run kept, keeps three titles on its way and lets go of them at its
end, so a second run records the same answers, with new seals and times.
To record `let-go-too-many.json` it then sends **let go** until portal-api
says too many, so a run after it waits a minute for the person's actions to
be taken again.
