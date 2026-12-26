import { useEffect, useRef } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Star } from 'lucide-react';
import { hasGoogleMapsKey, isQuotaError } from '../lib/mapsUtils';

export interface GooglePlacePhoto {
  url: string;
  authorName?: string;
  authorUri?: string;
}

export interface GooglePlaceRatingState {
  loading: boolean;
  errorMsg: string;
  displayName?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  photos?: GooglePlacePhoto[];
}

/**
 * Fetches live Google Places rating summary and photos (overall rating, total review count,
 * Google Maps URI, and photo URIs with attributions) strictly in-memory for the active view —
 * never stored in DB.
 */
function InnerGoogleRatingsBatch({
  placeIds,
  onResult,
}: {
  placeIds: string[];
  onResult: (placeId: string, state: GooglePlaceRatingState) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const requestedRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!placesLib || placeIds.length === 0) return;

    for (const rawId of placeIds) {
      const placeId = rawId.trim();
      if (!placeId || requestedRef.current.has(placeId)) continue;
      requestedRef.current.add(placeId);

      onResult(placeId, { loading: true, errorMsg: '' });

      const place = new placesLib.Place({ id: placeId });
      place
        .fetchFields({
          fields: ['displayName', 'rating', 'userRatingCount', 'googleMapsURI', 'photos'],
        })
        .then((res) => {
          if (!mountedRef.current) return;
          const p = res?.place ?? place;
          const photos: GooglePlacePhoto[] = (p.photos ?? [])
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
            .filter((item) => Boolean(item.url));

          onResult(placeId, {
            loading: false,
            errorMsg: '',
            displayName: p.displayName || undefined,
            rating: typeof p.rating === 'number' ? p.rating : undefined,
            userRatingCount:
              typeof p.userRatingCount === 'number' ? p.userRatingCount : undefined,
            googleMapsUri: p.googleMapsURI || undefined,
            photos,
          });
        })
        .catch((err) => {
          if (!mountedRef.current) return;
          isQuotaError(err);
          const detail = err instanceof Error ? err.message : '';
          onResult(placeId, {
            loading: false,
            errorMsg: detail
              ? `Unable to load Google rating/photos: ${detail}`
              : 'Unable to load the live Google rating right now. You can still view it on Google Maps.',
          });
        });
    }
  }, [placeIds, placesLib, onResult]);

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
