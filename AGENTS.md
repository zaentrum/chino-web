# chino-web

The web app of chino, zaentrum's video app: a React, Vite and TypeScript single-page app that
browses the library (movies and shows) and plays it over HLS with hls.js, served by nginx
from its image. It talks to chino-api on the same origin under `/api`: the catalog, playback,
the viewer's lists and progress, notices, bug reports, and the playback events it posts to
`/api/v1/play/events`. At start it reads the sign-in service from `GET /api/config` and signs
in with OpenID Connect. What it shows and does is in
[chino's specification](https://github.com/zaentrum/zaentrum/blob/main/spec/chino/README.md).
How a change is proposed and what a pull request has to pass is in the
[guide to contributing](https://github.com/zaentrum/.github/blob/main/CONTRIBUTING.md);
what may be built is in [building from the specification](https://github.com/zaentrum/zaentrum/blob/main/AGENTS.md).

## Build

```sh
npm ci
npm run build                 # tsc --noEmit && vite build -> dist/
docker build -t chino-web .   # nginx-unprivileged on 8080
```

The tests need Node 22.18 or later (`ci.yml` uses 24); the image builds on `node:20-alpine`.
The bundle has the placeholder base `/__BASE__/`. At start the image's
`docker-entrypoint.d/40-chino-base.sh` copies it under `BASE_PATH` (default `/`), rewrites
the placeholder and writes the nginx server block: the fallback to `index.html`, `/healthz`,
and long caching for `assets/`.
Settings shows the version the app was built as, `VITE_APP_VERSION` (`docker build --build-arg
VITE_APP_VERSION=…`), else `dev`; `image.yml` gives a release's number or the commit.

## Test

As `.github/workflows/ci.yml` runs them, in its jobs `build` and `docker`:

```sh
npm ci
npm test                      # node --test src/lib/*.test.ts && vitest run
npm run build
npx playwright install chromium && npm run test:browser
docker build -t chino-web:ci .
```

The rules' tests (`src/lib/*.test.ts`) run under Node, which strips their types itself. The
tests of hooks and components (`src/**/*.test.tsx`) run under Vitest in a jsdom DOM
(`vitest.config.ts`), with Vitest's fake timers and a stand-in for `fetch` and the sign-in
(`src/test/`), never a real wait. Neither needs anything else or skips anything.

The browser tests (`browser/*.spec.ts`, Playwright in Chromium) build the app and load it, with
every other host blocked. The two typefaces are the app's own: `src/fonts.css` declares them
from the pinned `@fontsource-variable` packages, their licences are in `public/licenses/`, and
`browser/fonts.spec.ts` fails where the page asks another host for anything (T.C5).

## Run it

```sh
npm ci
npm run dev                   # http://localhost:5173/, which sends on to /__BASE__/
```

There is no mock server for the app: it needs a chino-api. `harness/recorded/` holds what
portal-api answered about the server's addons with the sample addon installed, which the
tests read; `harness/record.mjs` records it again. The harness shows the templates of addons
in a browser, against those answers or a running portal-api
([harness/README.md](harness/README.md)):

```sh
npx vite --config harness/vite.config.ts   # http://localhost:5180/
```

The app's dev server proxies `/api` to `http://localhost:8080` (`vite.config.ts`), where chino-api
listens when run as its README says (`go run ./cmd/server`). At start the app reads
`/api/config`: the sign-in service (`oidcIssuer`, else `VITE_OIDC_AUTHORITY`) and its client
(`oidcClientId.web`, else `chino`); without an answer it says why, with Try again. It always
signs in. The sign-in returns to `VITE_OIDC_REDIRECT_URI`, by default `/auth/callback` on the
page's origin, which the dev server answers with 404, as it serves only under `/__BASE__/`.
The app reads `VITE_OIDC_AUTHORITY`, `VITE_OIDC_REDIRECT_URI` and
`VITE_OIDC_POST_LOGOUT_REDIRECT_URI` at build time, from `.env.local` for instance. On the
platform the image serves the app beside chino-api on one origin, as in the reference demo
([how it is deployed](https://github.com/zaentrum/zaentrum/blob/main/docs/reference-demo.md)).

## What the tests leave unchecked

- The tests cover the functions in `src/lib`; of the components, hooks and pages, the
  ones with a test in a DOM are a progress on an addon's page (its reading again, after
  an action too, and its bar), the rows of an addon's list across a read (their menu,
  focus, question and what is told), what the search page shows under its results,
  settings (its groups, their order and what each control sends) and the account
  page's buttons; of the hooks, the cards zap gets as a person swipes and when the
  app reads again after its event stream. Others
  have only tests that read their source. The templates of addons, the title's page that
  places them, an addon's pages in the frame with the avatar's menu, an action's toast
  and warning banner, and the bell's notices that open an addon's page, are looked at in
  the harness, by hand. jsdom lays nothing out and applies no stylesheet: a size, a
  place or a colour as drawn is checked there too.
- Playback: nothing plays a stream. hls.js, the browser's own HLS, the PGS subtitles' worker
  and the service worker (`public/sw.js`) are tried in browsers, by hand.
- No test meets a sign-in service, a chino-api or a portal-api: what the server's addons
  add is read against portal-api's answers as they were recorded (`harness/recorded/`).
- A person's other devices are tested against an invented chino-api (`src/test/devicesServer.ts`,
  `browser/devices.spec.ts`, `browser/deviceBar.spec.ts`, `browser/deviceControls.spec.ts`); in
  the browser the video element is stood in for, and the sharing of one connection between tabs,
  the bar over page loads and the full controls are run in Chromium alone. A finger on their
  seek bar and volume, and a screen reader, are tried by hand.
- The image is built on a pull request, not started: the entrypoint's `BASE_PATH` rewrite
  and the nginx block it writes have no test.
- Settings are drawn in a browser test against invented answers (`browser/settings.spec.ts`:
  columns, switches, sizes on a phone, the account page's buttons). Its group **addons**,
  what the server's addons add, is not in it: its rows are tested in jsdom, and it is
  looked at in the harness (`/settings`), by hand.

## Before a pull request

The organisation's shared check, the workflow's `neutrality-shared` job, is the
one neutrality check.
