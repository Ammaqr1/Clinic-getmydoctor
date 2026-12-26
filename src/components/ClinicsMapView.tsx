import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin } from 'lucide-react';
import {
  buildGoogleMapsDirectionsUrl,
  DEFAULT_INDIA_CENTER,
  formatDistance,
  GMP_ATTRIBUTION_IDS,
  hasGoogleMapsKey,
} from '../lib/mapsUtils';
import { formatINR } from '../lib/bookingEngine';
import { GoogleRatingInline, PlatformRatingInline } from './GoogleRatingFetcher';
import type { Clinic } from '../types/clinicq';

export interface ClinicMapItem {
  clinic: Clinic;
  distanceKm?: number | null;
  minFee?: number | null;
  doctorCount: number;
  hasToday: boolean;
  googleRating?: {
    rating?: number;
    userRatingCount?: number;
  };
  platformRating?: {
    avg: number;
    count: number;
  };
}

function ClinicMarkerWithInfoWindow({
  item,
  isSelected,
  onSelect,
  onClose,
}: {
  item: ClinicMapItem;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const { clinic, distanceKm, minFee, doctorCount, hasToday, googleRating, platformRating } = item;

  if (typeof clinic.latitude !== 'number' || typeof clinic.longitude !== 'number') {
    return null;
  }

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: clinic.latitude, lng: clinic.longitude }}
        onClick={onSelect}
        title={clinic.name}
      >
        <Pin
          background={isSelected ? '#D97706' : '#0F766E'}
          borderColor={isSelected ? '#92400E' : '#115E59'}
          glyphColor="#FFFFFF"
          scale={isSelected ? 1.2 : 1.0}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={270} onCloseClick={onClose}>
          <div className="p-1 space-y-1.5 text-foreground">
            <p className="text-[11px] font-medium text-muted-foreground">
              {clinic.city}
              {clinic.area ? ` · ${clinic.area}` : ''}
              {typeof distanceKm === 'number' ? ` · ${formatDistance(distanceKm)}` : ''}
            </p>
            <h3 className="font-display text-sm font-bold text-foreground leading-snug">
              {clinic.name}
            </h3>
            {(platformRating?.count || typeof googleRating?.rating === 'number') && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {platformRating && platformRating.count > 0 && (
                  <PlatformRatingInline
                    avg={platformRating.avg}
                    count={platformRating.count}
                    showLabel
                  />
                )}
                {typeof googleRating?.rating === 'number' && (
                  <GoogleRatingInline
                    rating={googleRating.rating}
                    userRatingCount={googleRating.userRatingCount}
                    showLabel
                  />
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground line-clamp-2">{clinic.address}</p>
            <p className="text-xs font-mono tabular-nums text-foreground">
              {doctorCount} {doctorCount === 1 ? 'doctor' : 'doctors'}
              {minFee !== null && minFee !== undefined ? ` · From ${formatINR(minFee)}` : ''}
              {hasToday ? ' · Open today' : ''}
            </p>
            <div className="pt-1 flex items-center gap-3">
              <Link
                to={`/c/${clinic.slug}`}
                className="px-2.5 py-1 text-xs font-semibold text-primary-foreground bg-primary rounded-lg hover:opacity-90"
              >
                Book Visit
              </Link>
              <a
                href={buildGoogleMapsDirectionsUrl(clinic)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                Directions
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function MapBoundsFitter({
  points,
}: {
  points: Array<{ lat: number; lng: number }>;
}) {
  const map = useMap();
  const pointsKey = useMemo(
    () => points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|'),
    [points]
  );

  useEffect(() => {
    if (!map || points.length === 0) return;
    if (points.length === 1) {
      map.panTo(points[0]);
      map.setZoom(14);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    points.forEach((pt) => bounds.extend(pt));
    map.fitBounds(bounds, 56);
  }, [map, pointsKey]);

  return null;
}

export function ClinicsMapView({
  items,
  userOrigin,
}: {
  items: ClinicMapItem[];
  userOrigin: { lat: number; lng: number; label: string } | null;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const mapsReady = hasGoogleMapsKey();

  const pinnedItems = useMemo(
    () =>
      items.filter(
        ({ clinic }) =>
          typeof clinic.latitude === 'number' && typeof clinic.longitude === 'number'
      ),
    [items]
  );

  const allPoints = useMemo(() => {
    const pts = pinnedItems.map(({ clinic }) => ({
      lat: clinic.latitude!,
      lng: clinic.longitude!,
    }));
    if (userOrigin) {
      pts.push({ lat: userOrigin.lat, lng: userOrigin.lng });
    }
    return pts;
  }, [pinnedItems, userOrigin]);

  const initialCenter =
    userOrigin
      ? { lat: userOrigin.lat, lng: userOrigin.lng }
      : allPoints[0] || DEFAULT_INDIA_CENTER;

  const handleClose = useCallback(() => setSelectedId(null), []);

  if (!mapsReady) {
    return (
      <div className="bg-card border border-border rounded-2xl p-6 text-sm text-muted-foreground">
        Interactive Google Map preview requires a configured Google Maps API key. You can still browse clinics and open Directions links directly.
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-soft">
      <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-primary" />
          Interactive Clinic Map ({pinnedItems.length} pinned {pinnedItems.length === 1 ? 'clinic' : 'clinics'})
        </span>
        {userOrigin && (
          <span className="text-muted-foreground">
            Centered near: <strong className="text-foreground">{userOrigin.label}</strong>
          </span>
        )}
      </div>

      {pinnedItems.length === 0 && !userOrigin ? (
        <div className="p-8 text-center text-sm text-muted-foreground">
          None of the matching clinics have a map pin saved yet. Clinics can add their Google Maps link or pin in Clinic Settings.
        </div>
      ) : (
        <div className="h-[420px] w-full">
          <GoogleMap
            defaultCenter={initialCenter}
            defaultZoom={pinnedItems.length === 1 ? 14 : 11}
            mapId="DEMO_MAP_ID"
            gestureHandling="greedy"
            streetViewControl={false}
            mapTypeControl={false}
            internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
            style={{ width: '100%', height: '100%' }}
          >
            <MapBoundsFitter points={allPoints} />

            {userOrigin && (
              <AdvancedMarker
                position={{ lat: userOrigin.lat, lng: userOrigin.lng }}
                title={`Your location: ${userOrigin.label}`}
              >
                <div className="flex flex-col items-center">
                  <div className="w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-md" />
                </div>
              </AdvancedMarker>
            )}

            {pinnedItems.map((item) => (
              <ClinicMarkerWithInfoWindow
                key={item.clinic.id}
                item={item}
                isSelected={selectedId === item.clinic.id}
                onSelect={() => setSelectedId(item.clinic.id)}
                onClose={handleClose}
              />
            ))}
          </GoogleMap>
        </div>
      )}
    </div>
  );
}
