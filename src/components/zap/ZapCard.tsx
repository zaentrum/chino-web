import { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Bookmark, Maximize, VolumeX } from 'lucide-react';
import { useAuth } from 'react-oidc-context';
import { DroppedSource, refusalCode, retryAfterMs, withPass, type PlaySession } from '../../lib/playSession';
import { useDeviceCaps } from '../../hooks/useDeviceCaps';
import { useItem } from '../../hooks/useItem';
import { useWatchlist } from '../../hooks/useUserFlags';
import { LISTS_CHANGED } from '../../hooks/useWatchlists';
import { FadeImage } from '../FadeImage';
import { pickZapMidpoint, type ZapSegment } from '../../hooks/useZapMidpoint';
import { episodeCode } from '../../lib/episodeFiles';
import { UNMUTE, UNMUTE_LOOK } from '../../lib/chromeWords';
import { UNMUTE_CHIP } from '../../lib/playerMenus';
import { ACTION_FOCUS, ICON_BUTTON, OFF_LOOK, actionLook, addToListName, watchlistPress } from '../../lib/titleActions';
import { HLS_BASE_CONFIG, startOnFirstVariant } from '../../lib/hlsConfig';
import { AMBIENT_COLUMNS, AMBIENT_ROWS, followClip } from '../../lib/zapAmbient';
import { HOLDS_ITSELF, heldClock, pageHold, type HeldClock } from '../../lib/pageHold';
import { soundUnmuted, soundWasRefused, unmuteChipShows, zapHold, type ZapSound } from '../../lib/zapHold';
import type { KatalogItem } from '../../hooks/useItems';

interface ZapCardProps {
  item: KatalogItem;
  /** True when this card is the visible one. Drives playback. Prev/next
   *  cards are inactive and only render their backdrop. */
  active: boolean;
  /** What the clip's addresses carry: the pass of the visit's play session,
   *  else the stream token. null while the session opens: nothing is asked. */
  pass: string | null;
  /** The visit's play session (lib/playSession.ts), one for all its cards. */
  session: PlaySession | null;
  /** Session-wide sound, owned by the parent (lib/zapHold.ts ZapSound):
   *  muted or not, and whether because the browser refused sound. Single
   *  source of truth across all cards so unmuting once doesn't have to be
   *  repeated on every swipe. */
  sound: ZapSound;
  /** Setter for the session's sound — wired to the autoplay-blocked
   *  fallback and its "unmute" (the card has no mute button: Zap
   *  plays with sound, and the device's volume is the mute). */
  setSound: (sound: ZapSound) => void;
  /** Fires once per item-becomes-active transition, deduped against
   *  the session-wide set the parent maintains. Used to log a
   *  zap_impression event without flicker-induced double-counting. */
  onImpression: (info: { itemId: string; midSec: number; midSource: string; features: ZapFeatures }) => void;
  /** Continuous-dwell timer flush. Parent stops the timer on card
   *  swap-out and converts dwellMs → zap_dwell / zap_skip_fast / zap_skip. */
  onDwellEnd: (info: { itemId: string; dwellMs: number; features: ZapFeatures }) => void;
  /** Video ended naturally (we reached the end of the source). Rare for
   *  zap (we start mid-content) but it's how we know "saw the whole
   *  scene". */
  onComplete: (info: { itemId: string; features: ZapFeatures }) => void;
  /** User pressed Watch, or the card anywhere — open full PlayerPage at
   *  the current playhead. Parent does the navigation. */
  onExpand: (info: { itemId: string; resumeSec: number; features: ZapFeatures }) => void;
  /** User pressed save/unsave. */
  onSaveToggle: (info: { itemId: string; saved: boolean; features: ZapFeatures }) => void;
}

export interface ZapFeatures {
  type?: string;
  genres?: string[];
  castNames?: string[];
}

/** Below this many milliseconds of accumulated wall-clock dwell we
 *  treat the cleanup as noise (StrictMode double-invoke, fast prop
 *  re-renders) and skip the onDwellEnd callback entirely. Any genuine
 *  human swipe takes longer than 100 ms from card-mount to gesture
 *  completion. */
const DWELL_NOISE_FLOOR_MS = 100;

/** Adapt quality to the network. The server's medium rung is ~3 Mbps
 *  and low is ~1.5 Mbps; on cellular / save-data we drop to low. */
function pickQuality(): 'low' | 'medium' {
  type NavConn = { effectiveType?: string; saveData?: boolean };
  const c = (navigator as Navigator & { connection?: NavConn }).connection;
  if (!c) return 'medium';
  if (c.saveData) return 'low';
  if (c.effectiveType && /^(slow-2g|2g|3g)$/.test(c.effectiveType)) return 'low';
  return 'medium';
}

export function ZapCard({
  item,
  active,
  pass,
  session,
  sound,
  setSound,
  onImpression,
  onDwellEnd,
  onComplete,
  onExpand,
  onSaveToggle,
}: ZapCardProps) {
  const auth = useAuth();
  const passRef = useRef(pass);
  passRef.current = pass;
  // Once in a session, hls.js takes the pass as it is when it asks
  // (xhrSetup) - the next session's, or the stream token while there is
  // none - so another pass builds no new source. No pass at all (the account
  // plays elsewhere) takes the source away.
  const sourcePass = pass && session?.held() && Hls.isSupported() ? 'session' : pass;
  // What the source was last built with.
  const builtWithRef = useRef<string | null>(null);
  // The source a refused request dropped is built again once the session has
  // answered, where the clip was (resumeAtRef).
  const resumeAtRef = useRef<number | null>(null);
  const renewedRef = useRef(false);
  const [rebuilt, setRebuilt] = useState(0);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const [dropped] = useState(
    () => new DroppedSource({ check: () => sessionRef.current?.check() ?? Promise.resolve('ended' as const) }, () => setRebuilt((n) => n + 1)),
  );
  useEffect(() => dropped.renewed(), [dropped, pass]);
  useEffect(() => () => dropped.stop(), [dropped]);
  // What this device decodes, as the player, the prefetch and the prewarm
  // send it (hooks/useDeviceCaps.ts): the server filters a packaged ladder
  // by it, and serves and warms the same rungs for all of them.
  const caps = useDeviceCaps();
  const watchlist = useWatchlist();
  const detail = useItem(item.id);

  const [segments, setSegments] = useState<ZapSegment[]>([]);
  // Marks the segments fetch as having SETTLED (success OR failure)
  // so we can gate playUrl below. Without this gate, playUrl is built
  // with segments=[] (→ percent midpoint), then rebuilt a moment
  // later when segments arrive with intro/credits markers (→
  // different seekSec). Each rebuild tears down hls.js and spawns a
  // fresh ffmpeg -ss on the server. The flag flips true on a 1.5 s
  // timeout too so a slow /segments endpoint can't block playback
  // indefinitely.
  // Read the bearer through a ref so silent OIDC renews don't
  // re-trigger the segments fetch on every renewal. The segments
  // endpoint is stable for a session — once we have the data we
  // don't want to repeat the request.
  const bearerRef = useRef(auth.user?.access_token);
  useEffect(() => { bearerRef.current = auth.user?.access_token; }, [auth.user?.access_token]);

  // Best-effort fetch — when segments land they upgrade midpoint from
  // 'percent' to 'segments'. The fetch DOES NOT gate playUrl: a CDP
  // probe (2026-06-02) found this fetch added 30-120ms (p95 3.3s) to
  // every card while never actually populating anything because the
  // server returns {items:[...]} and we used to read j.segments. Fix
  // the shape AND stop blocking playback on it.
  useEffect(() => {
    const token = bearerRef.current;
    if (!token) return;
    const ctrl = new AbortController();
    fetch(`/api/v1/items/${item.id}/segments`, {
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { items?: ZapSegment[]; segments?: ZapSegment[] } | null) => {
        // The endpoint emits `items` but accept either shape so this
        // hook is robust if the server contract is ever clarified.
        const segs = j?.items ?? j?.segments;
        if (Array.isArray(segs)) setSegments(segs);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [item.id]);

  // Fresh random ratio per item mount → each card lands at a
  // different scene. Cached in state so re-renders don't churn the
  // playUrl (which would tear down hls.js and double-transcode).
  // We re-roll only when item.id changes — same card on revisit
  // keeps its seek point, but swiping to a fresh card rolls a new one.
  const [randomRatio, setRandomRatio] = useState(() => Math.random());
  useEffect(() => {
    setRandomRatio(Math.random());
  }, [item.id]);

  // Pure derivation: same item + same segments + same ratio → same
  // seek point. Server warm-pool entries carry their own seekSec on
  // __zapSeekSec (chino-stream rolled the random and already pre-warmed
  // the relevant segments); when present we use it verbatim and skip
  // the client-side roll entirely so the cache hit lands on the right
  // bytes. The midSource string is validated against the closed union
  // so a misbehaving / future-versioned server can't poison the
  // downstream playUrl gate (which refuses 'fallback' sources).
  const midpoint = useMemo(() => {
    if (typeof item.__zapSeekSec === 'number' && item.__zapSeekSec > 0) {
      const allowed = ['segments', 'percent', 'fallback'] as const;
      type Allowed = (typeof allowed)[number];
      const raw = item.__zapMidSource;
      const source: Allowed = (allowed as readonly string[]).includes(raw ?? '')
        ? (raw as Allowed)
        : 'percent';
      return { seekSec: item.__zapSeekSec, source };
    }
    const durationMs = detail.data?.duration_ms ?? item.duration_ms;
    return pickZapMidpoint({ durationMs, segments, randomRatio });
  }, [item.__zapSeekSec, item.__zapMidSource, detail.data?.duration_ms, item.duration_ms, segments, randomRatio]);

  const features: ZapFeatures = useMemo(() => ({
    type: item.type,
    genres: detail.data?.genres,
    castNames: (detail.data?.cast ?? [])
      .filter((c) => !c.role || c.role === 'actor')
      .slice(0, 5)
      .map((c) => c.name),
  }), [item.type, detail.data?.genres, detail.data?.cast]);

  // Keep the latest features + callbacks in refs so the dwell effect
  // only re-fires on genuine active/item transitions. Without the
  // refs, useItem resolving (which flips features identity) would
  // tear the dwell effect down mid-card, fire onDwellEnd with a
  // tiny elapsed-ms, and the parent would classify that as a
  // zap_skip_fast — silently removing the active card from the queue.
  const featuresRef = useRef(features);
  useEffect(() => { featuresRef.current = features; }, [features]);
  const onDwellEndRef = useRef(onDwellEnd);
  useEffect(() => { onDwellEndRef.current = onDwellEnd; }, [onDwellEnd]);
  const onImpressionRef = useRef(onImpression);
  useEffect(() => { onImpressionRef.current = onImpression; }, [onImpression]);
  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; }, [onComplete]);

  const muted = sound.muted;
  // True once the video has painted at least one frame for this src.
  // Until then we keep the video element invisible and let the
  // backdrop poster fill the screen — otherwise the user stares at a
  // black rectangle for the 1-3 s ffmpeg -ss cold start. Reset on
  // every active→true / item.id transition so a re-mount on revisit
  // gets the same hide-then-fade-in treatment.
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  useEffect(() => {
    setHasFirstFrame(false);
  }, [item.id, active]);

  // Backdrop URL fallback chain — backdrop_url → poster_url → neutral
  // gradient. Without this, a 404 on the chosen URL would let FadeImage
  // render the broken-image icon + alt text in the corner (verified
  // visually on items like "Blue Eye Samurai" where backdrop_url 404s).
  // alt="" keeps the title from leaking into the UI as alt text even
  // mid-transition.
  const initialBg = item.backdrop_url || item.poster_url || '';
  const [bgSrc, setBgSrc] = useState(initialBg);
  const [bgFailed, setBgFailed] = useState(false);
  useEffect(() => {
    setBgSrc(item.backdrop_url || item.poster_url || '');
    setBgFailed(false);
  }, [item.id, item.backdrop_url, item.poster_url]);
  const onBgError = () => {
    // First failure: if we were on backdrop_url and a poster_url
    // exists, try the poster. Otherwise give up and let the gradient
    // do the work.
    if (bgSrc === item.backdrop_url && item.poster_url && item.poster_url !== bgSrc) {
      setBgSrc(item.poster_url);
      return;
    }
    setBgFailed(true);
  };

  // The video element. We always render it (so it can be the target of
  // hls.attachMedia when we go active) but only start the HLS pipeline
  // when active=true. Inactive cards show poster + title overlay only.
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  // Behind the notifications' screen the card is held (lib/pageHold.ts,
  // lib/zapHold.ts): paused, and played on from there when the screen
  // closes, with the sound as it was. Every start goes through it, so a
  // card still tuning as the screen opens waits for it to close.
  const setSoundRef = useRef(setSound);
  setSoundRef.current = setSound;
  const holdRef = useRef(
    zapHold({
      video: () => videoRef.current,
      soundRefused: () => setSoundRef.current(soundWasRefused()),
    }),
  );
  const dwellClockRef = useRef<HeldClock | null>(null);
  useEffect(() => {
    const hold = holdRef.current;
    const follow = (held: boolean) => {
      if (held) {
        hold.hold();
        dwellClockRef.current?.hold();
      } else {
        dwellClockRef.current?.release();
        hold.release();
      }
    };
    follow(pageHold.held);
    return pageHold.subscribe(follow);
  }, []);

  // Build the master.m3u8 URL once there is a pass. We used
  // to also wait on a segments-settled gate to avoid rebuilding hls.js
  // when /segments arrived late and shifted the midpoint, but in
  // practice the gate stalled every card by the full segments RTT
  // (median 400ms, p95 3.3s) without changing the seek — the response
  // shape was broken so segments stayed empty regardless. With the
  // shape fixed (see segments fetch above), a late arrival can still
  // shift the midpoint, but: (i) most packaged items have no analyzer
  // segments so this is a no-op; (ii) when it does shift, hls.js
  // rebuilds for one card — a small cost on the rare positive path,
  // vs the fetch-RTT cost we used to pay on every card.
  //
  // NOTE: we deliberately do NOT pass ?t=<seekSec> on the URL. The
  // chino-stream master handler honours ?t= for on-demand transcode
  // items but routes packaged (pre-built CMAF) items by a
  // HasCompletedPackage() check BEFORE caps/seek routing — packaged
  // items silently ignore ?t= and serve from source-time zero, which
  // would land every card on the opening logo. Instead we drive the
  // seek client-side: Hls.startPosition + a loadedmetadata
  // currentTime fallback. That works uniformly across packaged AND
  // transcoded streams: hls.js fetches segments containing seekSec,
  // and chino-stream produces them on demand for the transcode path.
  const playUrl = useMemo(() => {
    // A clip on show that gets a session's pass, or another one, is built
    // again where it is.
    const at = videoRef.current?.currentTime ?? 0;
    if (builtWithRef.current && builtWithRef.current !== sourcePass && session?.held() && active && at > 0) resumeAtRef.current = at;
    builtWithRef.current = sourcePass;
    const now = passRef.current;
    if (!sourcePass || !now) return '';
    if (midpoint.source === 'fallback' || midpoint.seekSec <= 0) return '';
    const q = pickQuality();
    const params = new URLSearchParams({ stream: now, q });
    if (caps) params.set('caps', caps);
    if (rebuilt > 0) params.set('_r', String(rebuilt));
    return `/api/v1/items/${item.id}/play/master.m3u8?${params.toString()}`;
  }, [sourcePass, item.id, midpoint.seekSec, midpoint.source, caps, rebuilt]);

  // ---- Impression: parent owns session-wide dedup, so we just fire
  // once per (item.id, became-active) transition. ----
  const impressionFiredRef = useRef<string | null>(null);
  useEffect(() => {
    if (!active) return;
    // detail.loading flips false on success AND on error (.finally in
    // useItem), so this gate eventually releases for every card —
    // including ones where /items/{id} returns 5xx and detail.data
    // stays null. Without this, a permanent detail-fetch failure used
    // to swallow the impression silently.
    const detailSettled = !detail.loading;
    if (!detailSettled && midpoint.source === 'fallback') return;
    if (impressionFiredRef.current === item.id) return;
    impressionFiredRef.current = item.id;
    onImpressionRef.current({
      itemId: item.id,
      midSec: midpoint.seekSec,
      midSource: midpoint.source,
      features: featuresRef.current,
    });
  }, [active, detail.loading, midpoint.seekSec, midpoint.source, item.id]);

  // Reset the impression dedup only on item.id change, NOT on
  // active=false. The pager can briefly oscillate the active card as
  // the IntersectionObserver crosses 0.5 ratios during snap-y
  // momentum; resetting on inactive would double-fire impressions on
  // every flicker.
  useEffect(() => {
    impressionFiredRef.current = null;
  }, [item.id]);

  // ---- Dwell timer: counts wall-clock ms while card is active ----
  // Deps deliberately limited to [active, item.id] so identity churn
  // on parent callbacks doesn't trigger spurious cleanups. The
  // callback is read through a ref at cleanup time.
  useEffect(() => {
    if (!active) return undefined;
    // The time behind the notifications' screen is not watching.
    const clock = heldClock(() => performance.now(), pageHold.held);
    dwellClockRef.current = clock;
    const startedItemId = item.id;
    return () => {
      if (dwellClockRef.current === clock) dwellClockRef.current = null;
      const elapsedMs = clock.elapsed();
      // StrictMode dev double-invokes effects: mount → cleanup →
      // mount. Without this floor, the synchronous cleanup would fire
      // onDwellEnd with elapsedMs ≈ 0, which the parent classifies as
      // a zap_skip_fast (poisoning the preference vector AND removing
      // the card from the queue before the user even sees it).
      if (elapsedMs < DWELL_NOISE_FLOOR_MS) return;
      onDwellEndRef.current({
        itemId: startedItemId,
        dwellMs: Math.round(elapsedMs),
        features: featuresRef.current,
      });
    };
  }, [active, item.id]);

  // ---- HLS lifecycle: mount only when active. Eager teardown on
  // active→false to free transcoder slots and MSE memory. ----
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !active || !playUrl) return;
    // Seek-on-metadata: regardless of how HLS is delivered (hls.js
    // or Safari native), once the video reports it knows its
    // duration we set currentTime = midpoint.seekSec. This is what
    // makes packaged items actually land mid-content instead of at
    // t=0 — the server-side ?t= path is ignored for those.
    const seekSec = resumeAtRef.current ?? midpoint.seekSec;
    resumeAtRef.current = null;
    dropped.stop();
    const seekIfNeeded = () => {
      if (seekSec > 0 && Math.abs(v.currentTime - seekSec) > 0.5) {
        v.currentTime = seekSec;
      }
    };
    v.addEventListener('loadedmetadata', seekIfNeeded, { once: true });

    if (!Hls.isSupported()) {
      // Safari / iOS native HLS path. Far simpler — set src, play().
      // A master's SUBTITLES renditions come as text tracks here, and the
      // browser turns a FORCED one on by itself: none shows over a card.
      const muteText = () => {
        for (let i = 0; i < v.textTracks.length; i++) {
          const t = v.textTracks[i];
          if (t.kind !== 'metadata' && t.mode !== 'disabled') t.mode = 'disabled';
        }
      };
      v.textTracks.addEventListener('addtrack', muteText);
      v.textTracks.addEventListener('change', muteText);
      // A request refused is only a media error here.
      const onSessionError = () => void session?.check();
      v.addEventListener('error', onSessionError);
      v.src = playUrl;
      v.muted = muted;
      // Autoplay-with-sound rejected: muted, with the "unmute" hint
      // (lib/zapHold.ts).
      holdRef.current.start();
      return () => {
        holdRef.current.reset();
        v.removeEventListener('loadedmetadata', seekIfNeeded);
        v.removeEventListener('error', onSessionError);
        v.textTracks.removeEventListener('addtrack', muteText);
        v.textTracks.removeEventListener('change', muteText);
        v.removeAttribute('src');
        v.load();
      };
    }

    const hls = new Hls({
      // No HLS subtitles over a card (lib/hlsConfig.ts).
      ...HLS_BASE_CONFIG,
      // Tight buffer: a zap card is ~10-30 s of viewing on average.
      // Anything more is wasted transcoder work if the user swipes
      // away. backBufferLength stays small for the same reason.
      maxBufferLength: 20,
      maxMaxBufferLength: 30,
      maxBufferSize: 50 * 1000 * 1000,
      backBufferLength: 4,
      fragLoadingMaxRetry: 4,
      manifestLoadingMaxRetry: 2,
      // Tell hls.js to start fetching segments at the zap midpoint
      // rather than at the playlist start. For packaged items this
      // means we skip downloading segments 0..seekSec entirely; for
      // on-demand transcode items the server only produces segments
      // covering seekSec onward. Either way the user sees the
      // mid-content scene instead of the opening logo.
      startPosition: seekSec,
      // Every request goes out with the session's pass as it is now.
      xhrSetup: (xhr, url) => {
        const now = session?.pass() ?? (session?.held() ? passRef.current : null);
        if (!now) return;
        const next = withPass(url, now);
        if (next !== url) xhr.open('GET', next, true);
      },
    });
    // On the variant the master lists first: the one chino-stream and the
    // prefetch (lib/zapPrefetch.ts) warmed; capped to the card's size from
    // the next fragment on.
    startOnFirstVariant(hls);
    hls.attachMedia(v);
    hls.on(Hls.Events.MEDIA_ATTACHED, () => {
      hls.loadSource(playUrl);
    });
    let retry: number | undefined;
    hls.on(Hls.Events.ERROR, (_, data) => {
      const status = (data.response as { code?: number } | undefined)?.code;
      const code = data.type === Hls.ErrorTypes.NETWORK_ERROR ? refusalCode(data.networkDetails) : '';
      // The session ended: its beat says by whom. There again, or another
      // one: the clip is built again, at its place. A refused pass: another
      // session is opened, once.
      const ended = status === 410 && code === 'session_ended';
      if (session && ((ended && session.held()) || (status === 401 && !renewedRef.current && session.pass()))) {
        renewedRef.current ||= !ended;
        const checked = ended ? session.check() : session.reopen();
        resumeAtRef.current = v.currentTime > 0 ? v.currentTime : null;
        hls.destroy();
        hlsRef.current = null;
        dropped.drop(checked);
        return;
      }
      // The server could not check the session: asked again after its
      // Retry-After.
      if (status === 503 && code === 'session_unchecked') {
        if (data.fatal) {
          retry = window.setTimeout(() => {
            if (/^(manifest|level)/.test(String(data.details))) hls.loadSource(playUrl);
            else hls.startLoad();
          }, retryAfterMs((data.networkDetails as XMLHttpRequest).getResponseHeader('Retry-After')) ?? 1000);
        }
        return;
      }
      if (!data.fatal) return;
      // No recovery loop here — if a zap card errors, just leave the
      // poster visible. The user will swipe past it.
      hls.destroy();
      hlsRef.current = null;
    });
    hlsRef.current = hls;
    v.muted = muted;
    // Try autoplay with sound. On a sidebar-click entry the gesture
    // satisfies most browsers, but Safari/iOS sometimes still block
    // — fall back to muted-with-banner so the video at least plays
    // (lib/zapHold.ts).
    holdRef.current.start();
    return () => {
      window.clearTimeout(retry);
      holdRef.current.reset();
      v.removeEventListener('loadedmetadata', seekIfNeeded);
      hls.destroy();
      hlsRef.current = null;
    };
    // muted is intentionally not in deps — toggling mute should NOT
    // tear down the HLS pipeline (handled by a separate effect below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, playUrl, midpoint.seekSec]);

  // Apply mute changes without rebuilding HLS.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;
  }, [muted]);

  // ---- onComplete (natural end of the source) ----
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onEnded = () => onCompleteRef.current({ itemId: item.id, features: featuresRef.current });
    v.addEventListener('ended', onEnded);
    return () => v.removeEventListener('ended', onEnded);
  }, [item.id]);

  // ---- First-frame detection so the backdrop can fade out only once
  // the video actually has something to show. `playing` fires after
  // the browser has decoded enough to start the playhead moving —
  // before that, the video element is just a black rectangle on top
  // of the backdrop. `loadeddata` is an extra safety net for native
  // HLS (Safari/iOS) where the playing event timing can lag. ----
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onFirstFrame = () => setHasFirstFrame(true);
    v.addEventListener('playing', onFirstFrame);
    v.addEventListener('loadeddata', onFirstFrame);
    return () => {
      v.removeEventListener('playing', onFirstFrame);
      v.removeEventListener('loadeddata', onFirstFrame);
    };
  }, [item.id]);

  // ---- The ambient light: the clip's own colours behind it, followed
  // slowly (lib/zapAmbient.ts). Until the clip's light is in, the title's
  // backdrop is the light. ----
  const ambientRef = useRef<HTMLCanvasElement>(null);
  const [ambientLit, setAmbientLit] = useState(false);
  useEffect(() => {
    setAmbientLit(false);
    const v = videoRef.current;
    const c = ambientRef.current;
    if (!active || !v || !c) return;
    return followClip(v, c, () => setAmbientLit(true));
  }, [item.id, active]);

  // Save is the Watchlist alone (lib/titleActions.ts watchlistPress), as
  // add to list's main part is: it never touches another list.
  const inWatchlist = watchlist.has(item.id);
  const toggleSave = () => {
    const { present } = watchlistPress(inWatchlist);
    void watchlist.toggle(item.id, present).then(() => window.dispatchEvent(new CustomEvent(LISTS_CHANGED)));
    onSaveToggle({ itemId: item.id, saved: present, features });
  };

  const expand = () => {
    const v = videoRef.current;
    // v.currentTime is the absolute wall-clock position in the source
    // because we seek client-side (Hls.startPosition / loadedmetadata
    // → currentTime). No midpoint offset to add — that double-counts
    // (and was the reason the full player was restarting from a
    // weird earlier point). Fall back to the picked seek when the
    // video element hasn't laid out yet.
    const resumeSec = v?.currentTime && v.currentTime > 0 ? v.currentTime : midpoint.seekSec;
    onExpand({ itemId: item.id, resumeSec, features });
  };

  return (
    // The card as the app draws it: the clip whole in the middle over its
    // own light; at the foot, what the title is on the left, Save over
    // Watch on the right. A tap anywhere on it watches, as Watch does.
    <div
      className="relative w-full h-full bg-black snap-start overflow-hidden cursor-pointer"
      style={{ containerType: 'size' }}
      onClick={expand}
    >
      {/* The light. Opaque layers, so a fade never lets the black behind
          them through: a neutral wash for a title without any image, over
          it the title's backdrop, over that the clip's colours once it
          plays, all blown up and blurred; then one veil, so the clip stays
          the brightest thing on the card. */}
      <div className="absolute inset-0 bg-gradient-to-br from-chino-surface via-chino-bg to-black" />
      {bgSrc && !bgFailed ? (
        <FadeImage
          src={bgSrc}
          alt=""
          onError={onBgError}
          className="absolute inset-0 w-full h-full object-cover scale-150 blur-3xl"
          loading="eager"
          decoding="async"
        />
      ) : null}
      <canvas
        ref={ambientRef}
        width={AMBIENT_COLUMNS}
        height={AMBIENT_ROWS}
        aria-hidden="true"
        className={`absolute inset-0 w-full h-full object-cover scale-150 blur-3xl transition-opacity duration-700 ${
          active && ambientLit ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div className="absolute inset-0 bg-black/40" />

      {/* The clip, whole, in the middle: full width where the card is
          taller than 16:9 (a phone), full height where it is wider. Over
          it until its first frame paints, the backdrop, so the 1-3 s cold
          start is not a black rectangle. The video is always in the DOM
          (hls.attachMedia needs a target) but only fed when active. */}
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full aspect-video"
        style={{ width: 'min(100cqw, calc(100cqh * 16 / 9))' }}
      >
        <video
          ref={videoRef}
          {...{ [HOLDS_ITSELF]: '' }}
          playsInline
          muted={muted}
          autoPlay={false}
          onPlay={() => session?.resume()}
          onTimeUpdate={() => session?.tick()}
          className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-300 ${
            active && hasFirstFrame ? 'opacity-100' : 'opacity-0'
          }`}
        />
        {bgSrc && !bgFailed ? (
          <img
            src={bgSrc}
            alt=""
            aria-hidden="true"
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
              active && hasFirstFrame ? 'opacity-0' : 'opacity-100'
            }`}
            decoding="async"
          />
        ) : null}
      </div>

      {/* Cold-start spinner so the user knows tuning is happening
          instead of wondering whether the card is broken. Hidden once
          the first frame paints. */}
      {active && !hasFirstFrame ? (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 text-white/80 text-xs tracking-wide animate-pulse">
          TUNING…
        </div>
      ) : null}

      {/* The foot, over a scrim that keeps it legible on the light: the
          title, its year and rating close together and three lines of
          the overview on the left; Save over Watch on the right, their
          icons alone; both on the bottom line. */}
      <div className="absolute inset-x-0 bottom-0 z-10 flex items-end gap-4 pl-5 pr-4 pt-12 pb-5 bg-gradient-to-t from-black/85 to-transparent">
        {/* The text keeps a readable measure on a wide card; the room
            beside it is its own, so Save and Watch stay at the edge. */}
        <div className="flex-1 min-w-0">
          <div className="max-w-[560px] space-y-1.5">
            <h2 className="text-white text-[22px] leading-7 font-semibold line-clamp-2 drop-shadow">
              {item.title}
            </h2>
            <div className="text-chino-text text-[13px] flex flex-wrap items-center gap-1.5">
              {/* Episode badge — shown when the catalog detail has season +
                  episode numbers populated (only true for type=episode
                  items). Uses the same SxxExx convention as MediaCard so
                  the user sees a consistent format across surfaces. */}
              {detail.data?.season_number != null && detail.data.episode_number != null ? (
                <span className="text-chino-accent font-medium tracking-wide">
                  {episodeCode(detail.data.season_number, detail.data.episode_number, detail.data.episodeEnd)}
                </span>
              ) : null}
              {item.year ? <span>{item.year}</span> : null}
              {item.rating ? (
                <span className="text-chino-accent">★ {Number(item.rating).toFixed(1)}</span>
              ) : null}
            </div>
            {detail.data?.description ? (
              <p className="text-chino-text text-[13px] leading-[19px] line-clamp-3">
                {detail.data.description}
              </p>
            ) : null}
          </div>
        </div>
        <div className="shrink-0 flex flex-col gap-3.5">
          {/* On solid fills, never see-through over the picture: the
              Watchlist's bookmark outlined on the plain surface, or dark
              on blue - one icon and one colour for the Watchlist, as on a
              title's page. */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleSave();
            }}
            className={`${ICON_BUTTON} ${actionLook('watchlist', inWatchlist)} ${ACTION_FOCUS} flex items-center justify-center`}
            title={addToListName(inWatchlist)}
            aria-label={addToListName(inWatchlist)}
          >
            <Bookmark aria-hidden className={`w-6 h-6 ${inWatchlist ? 'fill-current' : ''}`} />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              expand();
            }}
            className={`${ICON_BUTTON} ${OFF_LOOK} ${ACTION_FOCUS} flex items-center justify-center`}
            title="Watch"
            aria-label="Watch"
          >
            <Maximize className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* "unmute" — while the browser's refusal of sound keeps the session
          muted, on the card on show, every card, until it is pressed: a
          browser's muting is not the device's volume, so this is the one
          way back to sound (lib/zapHold.ts unmuteChipShows). The player's
          chip: on the solid surface, never a see-through one over the
          picture. */}
      {unmuteChipShows(sound, active) ? (
        <button
          onClick={(e) => {
            e.stopPropagation();
            setSound(soundUnmuted());
            holdRef.current.unmute();
          }}
          className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 ${UNMUTE_CHIP} ${UNMUTE_LOOK}`}
        >
          <VolumeX aria-hidden className="w-4 h-4" />
          <span>{UNMUTE}</span>
        </button>
      ) : null}
    </div>
  );
}
