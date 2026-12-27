import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { ExternalLink, Loader2, Star } from 'lucide-react';
import { hasGoogleMapsKey, isQuotaError } from '../lib/mapsUtils';

export interface GooglePlacePhoto {
  url: string;
  authorName?: string;
  authorUri?: string;
}

export interface GooglePlaceRatingState {
  loading: boolean;
  errorMsg: string;
  loaded?: boolean;
  hasPhotosLoaded?: boolean;
  displayName?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  photos?: GooglePlacePhoto[];
}

// In-memory ONLY cache for the current browser tab session (never persisted to DB or localStorage).
// Prevents re-fetching the same placeId when navigating between pages or paginating.
const sessionPlaceCache = new Map<string, GooglePlaceRatingState>();
const sessionListeners = new Map<string, Set<(state: GooglePlaceRatingState) => void>>();

function notifyPlaceState(placeId: string, state: GooglePlaceRatingState) {
  sessionPlaceCache.set(placeId, state);
  const subs = sessionListeners.get(placeId);
  if (subs) {
    subs.forEach((fn) => fn(state));
  }
}

export function getCachedGooglePlace(placeId?: string): GooglePlaceRatingState | undefined {
  const key = (placeId || '').trim();
  return key ? sessionPlaceCache.get(key) : undefined;
}

function subscribeGooglePlace(placeId: string, fn: (state: GooglePlaceRatingState) => void) {
  let set = sessionListeners.get(placeId);
  if (!set) {
    set = new Set();
    sessionListeners.set(placeId, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
    if (set && set.size === 0) {
      sessionListeners.delete(placeId);
    }
  };
}

/**
 * Fetches live Google Place details on demand (or for the Cover Photo Picker).
 * Caches in tab memory only — never written to DB or localStorage.
 */
export function useGooglePlaceLoader() {
  const placesLib = useMapsLibrary('places');
  const inFlightRef = useRef<Set<string>>(new Set());

  const loadPlace = useCallback(
    async (
      rawPlaceId: string,
      options?: { includePhotos?: boolean; force?: boolean }
    ): Promise<GooglePlaceRatingState | null> => {
      const placeId = rawPlaceId.trim();
      if (!placeId || !hasGoogleMapsKey() || !placesLib) return null;

      const includePhotos = Boolean(options?.includePhotos);
      const cached = sessionPlaceCache.get(placeId);
      if (
        !options?.force &&
        cached &&
        cached.loaded &&
        !cached.errorMsg &&
        (!includePhotos || cached.hasPhotosLoaded)
      ) {
        return cached;
      }

      const flightKey = `${placeId}:${includePhotos ? 'photos' : 'rating'}`;
      if (inFlightRef.current.has(flightKey)) return cached ?? null;
      inFlightRef.current.add(flightKey);

      notifyPlaceState(placeId, {
        ...(cached ?? { errorMsg: '' }),
        loading: true,
        errorMsg: '',
      });

      try {
        const place = new placesLib.Place({ id: placeId });
        const fields: string[] = ['displayName', 'rating', 'userRatingCount', 'googleMapsURI'];
        if (includePhotos) fields.push('photos');

        const res = await place.fetchFields({ fields });
        const p = res?.place ?? place;

        const photos: GooglePlacePhoto[] | undefined = includePhotos
          ? (p.photos ?? [])
              .slice(0, 8)
              .map((photo) => {
                const attr = photo.authorAttributions?.[0];
                let url = '';
                try {
                  url = photo.getURI({ maxWidth: 1000 });
                } catch {
                  url = '';
                }
                return {
                  url,
                  authorName: attr?.displayName || undefined,
                  authorUri: attr?.uri || undefined,
                };
              })
              .filter((item) => Boolean(item.url))
          : cached?.photos;

        const next: GooglePlaceRatingState = {
          loading: false,
          loaded: true,
          hasPhotosLoaded: includePhotos || cached?.hasPhotosLoaded,
          errorMsg: '',
          displayName: p.displayName || undefined,
          rating: typeof p.rating === 'number' ? p.rating : undefined,
          userRatingCount:
            typeof p.userRatingCount === 'number' ? p.userRatingCount : undefined,
          googleMapsUri: p.googleMapsURI || undefined,
          photos,
        };
        notifyPlaceState(placeId, next);
        return next;
      } catch (err) {
        isQuotaError(err);
        const detail = err instanceof Error ? err.message : '';
        const next: GooglePlaceRatingState = {
          ...(cached ?? {}),
          loading: false,
          loaded: false,
          errorMsg: detail
            ? `Unable to load Google rating: ${detail}`
            : 'Unable to load the live Google rating right now. You can still view it on Google Maps.',
        };
        notifyPlaceState(placeId, next);
        return next;
      } finally {
        inFlightRef.current.delete(flightKey);
      }
    },
    [placesLib]
  );

  return { loadPlace, ready: Boolean(placesLib) && hasGoogleMapsKey() };
}

/**
 * Keeps a component subscribed to a single placeId's in-memory Google Places state.
 */
export function useGooglePlaceState(placeId?: string): [
  GooglePlaceRatingState | undefined,
  (options?: { includePhotos?: boolean; force?: boolean }) => Promise<GooglePlaceRatingState | null>,
  boolean
] {
  const cleanId = (placeId || '').trim();
  const [state, setState] = useState<GooglePlaceRatingState | undefined>(() =>
    cleanId ? sessionPlaceCache.get(cleanId) : undefined
  );
  const { loadPlace, ready } = useGooglePlaceLoader();

  useEffect(() => {
    if (!cleanId) {
      setState(undefined);
      return;
    }
    setState(sessionPlaceCache.get(cleanId));
    return subscribeGooglePlace(cleanId, setState);
  }, [cleanId]);

  const trigger = useCallback(
    (options?: { includePhotos?: boolean; force?: boolean }) => {
      if (!cleanId) return Promise.resolve(null);
      return loadPlace(cleanId, options);
    },
    [cleanId, loadPlace]
  );

  return [state, trigger, ready];
}

/**
 * Fetches live Google Places rating summary and photos automatically.
 * Reserved strictly for explicit owner actions like ClinicCoverPhotoPicker.
 */
function InnerGoogleRatingsBatch({
  placeIds,
  onResult,
}: {
  placeIds: string[];
  onResult: (placeId: string, state: GooglePlaceRatingState) => void;
}) {
  const { loadPlace, ready } = useGooglePlaceLoader();
  const requestedRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!ready || placeIds.length === 0) return;

    for (const rawId of placeIds) {
      const placeId = rawId.trim();
      if (!placeId || requestedRef.current.has(placeId)) continue;
      requestedRef.current.add(placeId);

      const cached = sessionPlaceCache.get(placeId);
      if (cached?.loaded && cached.hasPhotosLoaded && !cached.errorMsg) {
        onResult(placeId, cached);
        continue;
      }

      onResult(placeId, { loading: true, errorMsg: '' });
      void loadPlace(placeId, { includePhotos: true }).then((next) => {
        if (!mountedRef.current || !next) return;
        onResult(placeId, next);
      });
    }
  }, [placeIds, ready, loadPlace, onResult]);

  return null;
}

export function GooglePlaceRatingsBatchFetcher({
  placeIds,
  onResult,
}: {
  placeIds: string[];
  onResult: (placeId: string, state: GooglePlaceRatingState) => void;
}) {
  if (!hasGoogleMapsKey() || placeIds.length === 0) return null;
  return <InnerGoogleRatingsBatch placeIds={placeIds} onResult={onResult} />;
}

export function GoogleRatingInline({
  rating,
  userRatingCount,
  showLabel = true,
  className = '',
}: {
  rating?: number;
  userRatingCount?: number;
  showLabel?: boolean;
  className?: string;
}) {
  if (typeof rating !== 'number') return null;

  return (
    <span
      className={`inline-flex items-center gap-1 text-xs text-foreground ${className}`}
      aria-label={`Google rating ${rating.toFixed(1)} out of 5${
        typeof userRatingCount === 'number'
          ? ` based on ${userRatingCount.toLocaleString('en-IN')} reviews`
          : ''
      }`}
    >
      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
      <span className="font-mono font-semibold tabular-nums">{rating.toFixed(1)}</span>
      {typeof userRatingCount === 'number' && (
        <span className="text-muted-foreground font-mono tabular-nums">
          ({userRatingCount.toLocaleString('en-IN')})
        </span>
      )}
      {showLabel && <span className="text-muted-foreground">on Google</span>}
    </span>
  );
}

/**
 * Click-to-reveal Google rating button with a subtle blurred rating preview.
 * Prevents burning Google Places quota until a visitor explicitly asks to see the rating.
 */
export function GoogleRatingRevealButton({
  placeId,
  mapsFallbackUrl,
  includePhotos = false,
  compact = false,
  label = 'See Google rating',
  onLoaded,
}: {
  placeId?: string;
  mapsFallbackUrl?: string;
  includePhotos?: boolean;
  compact?: boolean;
  label?: string;
  onLoaded?: (state: GooglePlaceRatingState) => void;
}) {
  const [state, triggerLoad, ready] = useGooglePlaceState(placeId);

  if (!placeId?.trim()) return null;

  if (state?.loaded && !state.errorMsg && typeof state.rating === 'number') {
    const href = state.googleMapsUri || mapsFallbackUrl;
    const content = (
      <GoogleRatingInline
        rating={state.rating}
        userRatingCount={state.userRatingCount}
        showLabel
        className={compact ? 'text-xs' : 'text-sm'}
      />
    );
    return href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="inline-flex items-center gap-1 hover:underline underline-offset-4"
      >
        {content}
        <ExternalLink className="w-3 h-3 text-muted-foreground shrink-0" />
      </a>
    ) : (
      content
    );
  }

  if (state?.loaded && !state.errorMsg && typeof state.rating !== 'number') {
    return (
      <span className="text-[11px] text-muted-foreground">
        No Google rating yet
      </span>
    );
  }

  if (!hasGoogleMapsKey()) {
    return mapsFallbackUrl ? (
      <a
        href={mapsFallbackUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-primary"
      >
        Google Maps
        <ExternalLink className="w-3 h-3" />
      </a>
    ) : null;
  }

  const handleClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const res = await triggerLoad({ includePhotos, force: Boolean(state?.errorMsg) });
    if (res) onLoaded?.(res);
  };

  if (state?.errorMsg) {
    return (
      <button
        type="button"
        onClick={(e) => void handleClick(e)}
        disabled={!ready}
        title={state.errorMsg}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
      >
        Retry Google rating
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => void handleClick(e)}
      disabled={state?.loading || !ready}
      aria-label={`Click to load live Google rating`}
      className={`relative inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-muted/60 hover:bg-muted hover:border-primary/40 transition-colors cursor-pointer disabled:cursor-wait ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <span
        aria-hidden="true"
        className="inline-flex items-center gap-0.5 blur-[2.5px] opacity-60 select-none pointer-events-none"
      >
        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
        <span className="font-mono font-semibold text-foreground">4.6</span>
        <span className="font-mono text-muted-foreground">(120)</span>
      </span>

      <span className="inline-flex items-center gap-1 font-medium text-foreground whitespace-nowrap">
        {state?.loading ? (
          <>
            <Loader2 className="w-3 h-3 animate-spin text-primary" />
            Loading…
          </>
        ) : (
          label
        )}
      </span>
    </button>
  );
}

export function PlatformRatingInline({
  avg,
  count,
  showLabel = true,
  className = '',
}: {
  avg?: number;
  count?: number;
  showLabel?: boolean;
  className?: string;
}) {
  if (typeof avg !== 'number' || typeof count !== 'number' || count <= 0) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 text-xs text-foreground ${className}`}
      aria-label={`GetMyDoctor rating ${avg.toFixed(1)} out of 5 based on ${count.toLocaleString('en-IN')} reviews`}
    >
      <Star className="w-3.5 h-3.5 fill-primary text-primary shrink-0" />
      <span className="font-mono font-semibold tabular-nums">{avg.toFixed(1)}</span>
      <span className="text-muted-foreground font-mono tabular-nums">
        ({count.toLocaleString('en-IN')})
      </span>
      {showLabel && <span className="text-muted-foreground">on GetMyDoctor</span>}
    </span>
  );
}
