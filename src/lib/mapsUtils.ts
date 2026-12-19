import type { Clinic } from '../types/clinicq';

export const GMP_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];
export const DEFAULT_INDIA_CENTER = { lat: 9.9312, lng: 76.2673 }; // Kochi fallback

export function hasGoogleMapsKey(): boolean {
  return Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
}

export function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const matched =
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('QuotaExceededError') ||
    msg.includes('429');
  if (matched) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
  return matched;
}

export interface ParsedGoogleMapsUrl {
  cleanUrl?: string;
  lat?: number;
  lng?: number;
  placeId?: string;
  placeQuery?: string;
  isShortLink?: boolean;
  isValidGoogleUrl: boolean;
}

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Pulls a Google Maps URL or raw lat/lng pair out of arbitrary pasted text
 * (e.g. mobile "Share" text containing clinic name + URL).
 */
export function extractGoogleMapsInput(rawInput: string): {
  url?: string;
  coords?: { lat: number; lng: number };
  hintText?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return {};

  const directCoord = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (directCoord) {
    const lat = Number(directCoord[1]);
    const lng = Number(directCoord[2]);
    if (isValidLatLng(lat, lng)) {
      return { coords: { lat, lng } };
    }
  }

  const urlMatch = trimmed.match(
    /(?:https?:\/\/[^\s]+|(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co|share\.google|maps\.google\.com|(?:www\.)?google\.[a-z.]+\/maps)[^\s]*)/i
  );
  if (urlMatch) {
    const matched = urlMatch[0];
    const cleanUrl = matched.startsWith('http') ? matched : `https://${matched}`;
    const hintText = trimmed.replace(matched, '').trim() || undefined;
    return { url: cleanUrl, hintText };
  }

  return {};
}

/**
 * Extracts coordinates, placeId, or place name query from a pasted Google Maps link.
 */
export function parseGoogleMapsUrl(rawUrl: string): ParsedGoogleMapsUrl {
  const extracted = extractGoogleMapsInput(rawUrl);
  if (extracted.coords) {
    return {
      lat: extracted.coords.lat,
      lng: extracted.coords.lng,
      isValidGoogleUrl: true,
    };
  }

  const target = extracted.url || rawUrl.trim();
  if (!target) {
    return { isValidGoogleUrl: false };
  }

  let parsed: URL | null = null;
  try {
    parsed = new URL(target.startsWith('http') ? target : `https://${target}`);
  } catch {
    return { isValidGoogleUrl: false };
  }

  const host = parsed.hostname.toLowerCase();
  const isShortLink =
    host === 'maps.app.goo.gl' ||
    host === 'g.co' ||
    host === 'share.google' ||
    (host === 'goo.gl' && parsed.pathname.toLowerCase().startsWith('/maps'));

  const isGoogleMapsHost =
    isShortLink ||
    host === 'maps.google.com' ||
    /^(?:www\.|maps\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$/.test(host);

  if (!isGoogleMapsHost) {
    return { isValidGoogleUrl: false };
  }

  if (isShortLink) {
    return { cleanUrl: parsed.href, isShortLink: true, isValidGoogleUrl: true };
  }

  const full = decodeURIComponent(parsed.href);
  const placeId = parsed.searchParams.get('query_place_id') || undefined;

  // Helper to extract readable place name from /maps/place/<name>, /maps/search/<name>, or ?q=
  const pathPlaceMatch =
    parsed.pathname.match(/\/maps\/place\/([^/]+)/) ||
    parsed.pathname.match(/\/maps\/search\/([^/]+)/);
  let placeQuery = pathPlaceMatch
    ? decodeURIComponent(pathPlaceMatch[1].replace(/\+/g, ' ')).trim()
    : undefined;
  if (placeQuery && /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(placeQuery)) {
    placeQuery = undefined;
  }

  if (!placeQuery) {
    const qp = parsed.searchParams.get('q') || parsed.searchParams.get('query');
    if (qp && qp.trim() && !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(qp.trim())) {
      placeQuery = qp.trim();
    }
  }

  if (!placeQuery && extracted.hintText) {
    placeQuery = extracted.hintText;
  }

  // 1. Exact pin marker coordinates (!3dLAT!4dLNG) inside Google Maps data path
  const pinMatch = full.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pinMatch) {
    const lat = Number(pinMatch[1]);
    const lng = Number(pinMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { cleanUrl: parsed.href, lat, lng, placeId, placeQuery, isValidGoogleUrl: true };
    }
  }

  // 2. Embed pb format (!2dLNG!3dLAT)
  const embedMatch = full.match(/!2d(-?\d+(?:\.\d+)?)!3d(-?\d+(?:\.\d+)?)/);
  if (embedMatch) {
    const lng = Number(embedMatch[1]);
    const lat = Number(embedMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { cleanUrl: parsed.href, lat, lng, placeId, placeQuery, isValidGoogleUrl: true };
    }
  }

  // 3. Query parameters (?q=lat,lng, ?query=lat,lng, ?ll=lat,lng, ?center=lat,lng, ?destination=lat,lng)
  for (const key of ['q', 'query', 'll', 'center', 'destination', 'sll']) {
    const val = parsed.searchParams.get(key);
    if (val) {
      const coordMatch = val.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
      if (coordMatch) {
        const lat = Number(coordMatch[1]);
        const lng = Number(coordMatch[2]);
        if (isValidLatLng(lat, lng)) {
          return { cleanUrl: parsed.href, lat, lng, placeId, placeQuery, isValidGoogleUrl: true };
        }
      }
    }
  }

  // 4. Viewport / place URL coordinates (@lat,lng,zoom)
  const atMatch = full.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { cleanUrl: parsed.href, lat, lng, placeId, placeQuery, isValidGoogleUrl: true };
    }
  }

  return { cleanUrl: parsed.href, placeId, placeQuery, isValidGoogleUrl: true };
}

/**
 * Haversine great-circle distance in kilometers.
 */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistance(km: number): string {
  if (km < 1) {
    return `${Math.max(50, Math.round(km * 1000))} m away`;
  }
  return `${km.toFixed(1)} km away`;
}

export function buildGoogleMapsUrlFromCoords(
  lat: number,
  lng: number,
  placeId?: string
): string {
  const base = `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
  return placeId ? `${base}&query_place_id=${encodeURIComponent(placeId)}` : base;
}

export function buildGoogleMapsDirectionsUrl(
  clinic: Pick<Clinic, 'name' | 'address' | 'city' | 'mapUrl' | 'latitude' | 'longitude' | 'placeId'>
): string {
  if (typeof clinic.latitude === 'number' && typeof clinic.longitude === 'number') {
    const base = `https://www.google.com/maps/dir/?api=1&destination=${clinic.latitude.toFixed(6)},${clinic.longitude.toFixed(6)}`;
    return clinic.placeId ? `${base}&destination_place_id=${encodeURIComponent(clinic.placeId)}` : base;
  }
  if (clinic.mapUrl && /^https?:\/\//i.test(clinic.mapUrl)) {
    return clinic.mapUrl;
  }
  const query = [clinic.name, clinic.address, clinic.city].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
