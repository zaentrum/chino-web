import { useEffect, useMemo, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { NATIVE_TOKEN } from '../lib/caps';
import { fileNeighbours, seasonEpisodes } from '../lib/episodeFiles';
import { serverSubtitleLanguages, subtitleEntries, subtitleMenu } from '../lib/subtitles';
import { mergeSubtitles, webSidecars, type Subtitle, type SubtitlesResponse, type TrackInfo } from '../lib/trackMenus';
import type { Segment } from '../components/SegmentMarks';
import { refinedDeviceCaps } from './useDeviceCaps';
import { usePlaybackSettings } from './usePlaybackSettings';

// What the full controls of another device ask the server of the title it
// plays: what the player asks of its own (spec/chino/casting.md 14.7.4). A
// read that fails leaves its part out.

/** `pick` of the answer of `url`, for the title `key`; null until it is there.
 *  Read again with a renewed sign-in, keeping what was read. */
function useRead<T>(key: string, url: string | null, token: string | undefined, pick: (body: unknown) => T | null): T | null {
  const [read, setRead] = useState<{ key: string; value: T } | null>(null);
  useEffect(() => {
    if (!url || !token) return;
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal, headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: unknown) => {
        if (ctrl.signal.aborted || body === null) return;
        const value = pick(body);
        if (value !== null) setRead({ key, value });
      })
      .catch(() => undefined);
    return () => ctrl.abort();
    // `pick` says the same of the same address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, url, token]);
  return read?.key === key ? read.value : null;
}

interface Item {
  title: string;
  parentId: string | null;
}

const itemOf = (body: unknown): Item => {
  const j = body as { type?: unknown; title?: unknown; parent_id?: unknown };
  return {
    title: typeof j.title === 'string' ? j.title : '',
    parentId: j.type === 'episode' && typeof j.parent_id === 'string' ? j.parent_id : null,
  };
};
const segmentsOf = (body: unknown): Segment[] | null => {
  const list = (body as { segments?: unknown }).segments;
  return Array.isArray(list) ? (list as Segment[]).filter((s) => s.kind !== 'chapter') : null;
};
const tracksOf = (body: unknown) => {
  const j = body as { audio_tracks?: TrackInfo[]; subtitle_tracks?: TrackInfo[] };
  return { audio: j.audio_tracks ?? [], embedded: j.subtitle_tracks ?? [] };
};
const sidecarsOf = (body: unknown): Subtitle[] => webSidecars((body as SubtitlesResponse).subtitles ?? []);

export function useControlsTitle(itemId: string | null, can: readonly string[]) {
  const auth = useAuth();
  const token = auth.user?.access_token;
  const id = itemId ?? '';
  const at = itemId ? `/api/v1/items/${encodeURIComponent(itemId)}` : null;

  const item = useRead(id, at, token, itemOf);
  const series = item?.parentId ?? null;
  const steps = can.includes('next') || can.includes('previous');
  const episodes = useRead(
    series ?? '',
    series && steps ? `/api/v1/series/${encodeURIComponent(series)}/episodes` : null,
    token,
    seasonEpisodes,
  );
  const segments = useRead(id, at && `${at}/segments`, token, segmentsOf);

  // This browser's caps, with E-AC-3 and not as a browser that plays HLS by
  // itself: then the 5.1 tracks are in the list as a TV has them.
  const [caps, setCaps] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void refinedDeviceCaps().then((c) => {
      const tokens = c.split(',').filter((t) => t && t !== NATIVE_TOKEN && t !== 'eac3');
      if (live) setCaps([...tokens, 'eac3'].join(','));
    });
    return () => {
      live = false;
    };
  }, []);
  const tracked = can.includes('audio') || can.includes('subtitles');
  const info = useRead(
    id,
    at && caps && tracked ? `${at}/play/info?${new URLSearchParams({ caps, q: 'high' }).toString()}` : null,
    token,
    tracksOf,
  );
  const subtitled = can.includes('subtitles');
  const sidecars = useRead(id, at && subtitled ? `${at}/subtitles` : null, token, sidecarsOf);

  const [serverLanguages, setServerLanguages] = useState<readonly string[] | null>(null);
  useEffect(() => {
    if (!token || !subtitled) return;
    let live = true;
    void serverSubtitleLanguages(async () => {
      const r = await fetch('/api/v1/subtitles/languages', { headers: { Authorization: `Bearer ${token}` } });
      return { status: r.status, body: r.ok ? await r.json().catch(() => null) : null };
    }).then((langs) => {
      if (live) setServerLanguages(langs);
    });
    return () => {
      live = false;
    };
    // Once: a renewed bearer asks nothing new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!token, subtitled]);
  const { settings } = usePlaybackSettings(serverLanguages);

  // The menu, as the player makes it; the lines themselves are never fetched
  // here, so no address needs a pass.
  const embedded = info?.embedded;
  const menuOf = useMemo(() => {
    const entries = subtitleEntries(mergeSubtitles(id, embedded, sidecars ?? [], ''));
    const device = navigator.languages?.[0] ?? navigator.language ?? null;
    return (on: string | null) =>
      subtitleMenu(entries, {
        preferred: settings.subtitles.preferredLang,
        audio: settings.audio.preferredLang,
        device,
        serverLanguages: serverLanguages ?? [],
        on,
      });
  }, [id, embedded, sidecars, serverLanguages, settings.subtitles.preferredLang, settings.audio.preferredLang]);

  const file = episodes && itemId ? fileNeighbours(episodes, itemId) : null;
  return {
    /** The episode's own title, "" until it is read. */
    episodeTitle: file?.current?.episode.title || item?.title || '',
    previous: !!file?.prev,
    next: !!file?.next,
    segments: segments ?? [],
    audio: info?.audio ?? [],
    subtitleMenu: menuOf,
  };
}

export type ControlsTitle = ReturnType<typeof useControlsTitle>;
