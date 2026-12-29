import { useLayoutEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
import { fadeOnError, fadeOnLoad, fadeOnSeen, fadeOnSrc, fadeShowsPlaceholder, fadeStart, type FadeState } from '../lib/fadeImage';
import { ArtworkPlaceholder } from './ArtworkPlaceholder';

interface FadeImageProps extends ImgHTMLAttributes<HTMLImageElement> {
  /**
   * When set, a missing/empty `src` or an image that fails to load
   * renders an <ArtworkPlaceholder> filling the identical slot (same
   * `className`, so no layout shift) instead of a broken-image glyph.
   * The value drives the placeholder initials; pass '' for the `>c`
   * brand mark. Leave undefined to opt out (legacy behaviour: alt text
   * / parent fallback shows through).
   */
  fallbackTitle?: string;
  /** The placeholder's element: 'span' inside a button. */
  fallbackAs?: 'div' | 'span';
  /** The placeholder's letters fit a small slot. */
  fallbackSmall?: boolean;
}

/**
 * <img> that stays invisible until the browser has decoded the full
 * image, then fades in over 500ms. On slow connections this replaces
 * the partial top-to-bottom paint of a JPEG/AVIF with a clean
 * placeholder→image transition — the wait feels like an intentional
 * UX touch instead of a network hiccup.
 *
 * Behaviour notes:
 *  - When `fallbackTitle` is set, a genuinely un-loadable image (empty
 *    src or terminal 404) is replaced by an <ArtworkPlaceholder>. The
 *    caller's own onError still runs FIRST — call sites that retry by
 *    swapping `src` (EpisodesList backdrop→poster, ZapCard) get a fresh
 *    load attempt, and a later successful onLoad clears the error, so
 *    the placeholder only ever shows for images that truly can't load.
 *  - A picture the browser holds already is shown at once, however early
 *    its load came (lib/fadeImage.ts).
 */
export function FadeImage({ className = '', onLoad, onError, fallbackTitle, fallbackAs, fallbackSmall, src, ...rest }: FadeImageProps) {
  // What is known about this `src` (lib/fadeImage.ts). A src change
  // (including a call-site onError retry that swaps it) re-arms the element
  // for a fresh load attempt - here, while rendering, so before the element
  // gets the new address and so before any of its events. Never reset after
  // the fact: a picture the browser holds already can load before React's
  // effects run.
  const [held, setHeld] = useState<FadeState>(() => fadeStart(src));
  let fade = held;
  if (held.src !== src) {
    fade = fadeOnSrc(held, src);
    setHeld(fade);
  }
  const fadeRef = useRef(fade);
  fadeRef.current = fade;
  const img = useRef<HTMLImageElement | null>(null);

  // The element is there: complete already, it counts as loaded (its load
  // may have come before anyone listened); complete and broken, its error is
  // asked for again, so the caller's onError and the placeholder run.
  useLayoutEffect(() => {
    const el = img.current;
    if (!el) return;
    const { state, retry } = fadeOnSeen(fadeRef.current, el);
    if (state !== fadeRef.current) setHeld(state);
    if (retry) {
      const again = el.getAttribute('src');
      if (again) el.setAttribute('src', again);
    }
  }, [src]);

  if (fadeShowsPlaceholder(fade, fallbackTitle)) {
    return <ArtworkPlaceholder title={fallbackTitle} className={className} as={fallbackAs} small={fallbackSmall} />;
  }

  return (
    <img
      {...rest}
      ref={img}
      src={src}
      onLoad={(e) => {
        setHeld((s) => (s.src === src ? fadeOnLoad(s) : s));
        onLoad?.(e);
      }}
      onError={(e) => {
        // Resolved URL of the image that just failed.
        const failedSrc = e.currentTarget.src;
        // Let the caller's retry run first — it may swap e.currentTarget.src
        // (EpisodesList backdrop→poster), which fires a fresh load.
        onError?.(e);
        // Only fall back to the placeholder when the handler did NOT swap
        // to a different URL — otherwise the new load is in flight and a
        // premature placeholder would flash over it.
        const swapped = e.currentTarget.src !== failedSrc;
        setHeld((s) => (s.src === src ? fadeOnError(s, swapped) : s));
      }}
      className={`${className} transition-opacity duration-500 ease-out ${fade.loaded ? 'opacity-100' : 'opacity-0'}`}
    />
  );
}
