import { useCallback, useEffect, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Crosshair, ExternalLink, Link2, Loader2, MapPin, Search, X } from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import {
  buildGoogleMapsUrlFromCoords,
  DEFAULT_INDIA_CENTER,
  GMP_ATTRIBUTION_IDS,
  hasGoogleMapsKey,
  isQuotaError,
  parseGoogleMapsUrl,
} from '../lib/mapsUtils';

export interface ClinicLocationValue {
  mapUrl: string;
  latitude?: number;
  longitude?: number;
  placeId?: string;
}

interface ClinicLocationPickerProps {
  value: ClinicLocationValue;
  onChange: (next: ClinicLocationValue) => void;
  onAddressAutofill?: (details: {
    name?: string;
    address?: string;
    city?: string;
    area?: string;
  }) => void;
}

function MapCameraSync({ lat, lng }: { lat?: number; lng?: number }) {
  const map = useMap();

  useEffect(() => {
    if (!map || typeof lat !== 'number' || typeof lng !== 'number') return;
    map.panTo({ lat, lng });
    if ((map.getZoom() ?? 0) < 15) {
      map.setZoom(16);
    }
  }, [map, lat, lng]);

  return null;
}

function extractAddressParts(
  components?: google.maps.places.AddressComponent[]
): { city?: string; area?: string } {
  if (!components || components.length === 0) return {};
  const cityComp =
    components.find((c) => c.types.includes('locality')) ||
    components.find((c) => c.types.includes('administrative_area_level_2'));
  const areaComp =
    components.find((c) => c.types.includes('sublocality_level_1')) ||
    components.find((c) => c.types.includes('sublocality')) ||
    components.find((c) => c.types.includes('neighborhood'));

  return {
    city: cityComp?.longText || undefined,
    area: areaComp?.longText || undefined,
  };
}

function PlacesSearchInput({
  placesLib,
  onSelectPlace,
  onStatus,
}: {
  placesLib: google.maps.PlacesLibrary | null;
  onSelectPlace: (place: google.maps.places.Place) => Promise<void>;
  onStatus: (text: string, isError?: boolean) => void;
}) {
  const [searchInput, setSearchInput] = useState('');
  const { suggestions, isLoading, error, retry, resetSession } =
    useAutocompleteSuggestions(searchInput, {
      includedRegionCodes: ['in'],
    });

  const handleClick = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    if (!placesLib || !suggestion.placePrediction) return;
    try {
      await onSelectPlace(suggestion.placePrediction.toPlace());
      setSearchInput('');
      resetSession();
    } catch (err) {
      isQuotaError(err);
      onStatus('Unable to load place details right now. You can click the map to pin manually.', true);
    }
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Or search clinic name / address on Google Maps..."
          className="w-full pl-9 pr-9 py-2 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
        />
        {isLoading && (
          <Loader2 className="w-4 h-4 text-primary animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
        )}
      </div>

      {error && (
        <p className="text-xs text-destructive flex items-center gap-2">
          <span>Place search temporarily unavailable.</span>
          <button type="button" onClick={retry} className="underline font-semibold cursor-pointer">
            Retry
          </button>
        </p>
      )}

      {suggestions.length > 0 && (
        <ul className="bg-card border border-border rounded-xl divide-y divide-border shadow-soft max-h-48 overflow-y-auto">
          {suggestions.map((suggestion) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => void handleClick(suggestion)}
                  className="w-full text-left px-3 py-2.5 text-xs hover:bg-muted transition-colors flex items-start gap-2 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                  <span className="text-foreground">{pred.text.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ClinicLocationPickerCore({
  value,
  onChange,
  onAddressAutofill,
  placesLib,
  mapsAvailable,
}: ClinicLocationPickerProps & {
  placesLib: google.maps.PlacesLibrary | null;
  mapsAvailable: boolean;
}) {
  const [linkStatus, setLinkStatus] = useState<{ text: string; isError?: boolean } | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);

  const hasCoords =
    typeof value.latitude === 'number' &&
    typeof value.longitude === 'number' &&
    Number.isFinite(value.latitude) &&
    Number.isFinite(value.longitude);

  const handleStatus = useCallback((text: string, isError?: boolean) => {
    setLinkStatus({ text, isError });
  }, []);

  const applyFetchedPlace = useCallback(
    async (
      place: google.maps.places.Place,
      override?: { mapUrl?: string; lat?: number; lng?: number }
    ) => {
      await place.fetchFields({
        fields: [
          'id',
          'displayName',
          'formattedAddress',
          'location',
          'addressComponents',
          'googleMapsURI',
        ],
      });

      const lat =
        typeof override?.lat === 'number'
          ? override.lat
          : place.location?.lat();
      const lng =
        typeof override?.lng === 'number'
          ? override.lng
          : place.location?.lng();

      if (typeof lat !== 'number' || typeof lng !== 'number') {
        throw new Error('Selected place did not include map coordinates.');
      }

      const placeId = place.id || undefined;
      const mapUrl =
        override?.mapUrl ||
        place.googleMapsURI ||
        buildGoogleMapsUrlFromCoords(lat, lng, placeId);

      onChange({
        mapUrl,
        latitude: lat,
        longitude: lng,
        placeId,
      });

      const { city, area } = extractAddressParts(place.addressComponents);
      onAddressAutofill?.({
        name: place.displayName || undefined,
        address: place.formattedAddress || undefined,
        city,
        area,
      });

      setLinkStatus({
        text: `Extracted ${place.displayName || 'clinic location'} (${lat.toFixed(5)}, ${lng.toFixed(5)}) and filled address details.`,
      });
    },
    [onChange, onAddressAutofill]
  );

  const lookupPlaceDetails = useCallback(
    async (opts: {
      queryText?: string;
      placeId?: string;
      lat?: number;
      lng?: number;
      cleanUrl: string;
    }): Promise<{ matched: boolean; errorDetail?: string }> => {
      if (!placesLib) {
        return { matched: false, errorDetail: 'Google Places library is still loading. Try again in a moment.' };
      }

      let lastError: string | undefined;
      const recordErr = (err: unknown) => {
        isQuotaError(err);
        const msg = err instanceof Error ? err.message : String(err ?? '');
        if (msg) lastError = msg;
      };

      const applyMatch = (match: google.maps.places.Place): boolean => {
        const finalLat =
          typeof opts.lat === 'number' ? opts.lat : match.location?.lat();
        const finalLng =
          typeof opts.lng === 'number' ? opts.lng : match.location?.lng();

        if (typeof finalLat !== 'number' || typeof finalLng !== 'number') {
          return false;
        }

        const { city, area } = extractAddressParts(match.addressComponents);
        onChange({
          mapUrl:
            opts.cleanUrl ||
            match.googleMapsURI ||
            buildGoogleMapsUrlFromCoords(finalLat, finalLng, match.id || undefined),
          latitude: finalLat,
          longitude: finalLng,
          placeId: match.id || undefined,
        });
        onAddressAutofill?.({
          name: match.displayName || undefined,
          address: match.formattedAddress || undefined,
          city,
          area,
        });
        setLinkStatus({
          text: `Extracted ${match.displayName || 'clinic location'} (${finalLat.toFixed(5)}, ${finalLng.toFixed(5)}) and filled address details.`,
        });
        return true;
      };

      // 1. Direct lookup by Place ID
      if (opts.placeId) {
        try {
          const place = new placesLib.Place({ id: opts.placeId });
          await applyFetchedPlace(place, {
            mapUrl: opts.cleanUrl,
            lat: opts.lat,
            lng: opts.lng,
          });
          return { matched: true };
        } catch (err) {
          recordErr(err);
        }
      }

      // 2. Text search using place name / title (with optional lat/lng bias)
      const fields = [
        'id',
        'displayName',
        'formattedAddress',
        'location',
        'addressComponents',
        'googleMapsURI',
      ];
      if (opts.queryText) {
        try {
          const searchReq: google.maps.places.SearchByTextRequest = {
            textQuery: opts.queryText,
            fields,
            maxResultCount: 1,
          };
          if (typeof opts.lat === 'number' && typeof opts.lng === 'number') {
            searchReq.locationBias = {
              center: { lat: opts.lat, lng: opts.lng },
              radius: 1500,
            };
          } else {
            searchReq.region = 'IN';
          }
          const { places } = await placesLib.Place.searchByText(searchReq);
          if (places?.[0] && applyMatch(places[0])) {
            return { matched: true };
          }
        } catch (err) {
          recordErr(err);
        }
      }

      // 3. Nearby search fallback when we have coordinates but no Place ID yet
      if (typeof opts.lat === 'number' && typeof opts.lng === 'number') {
        try {
          const { places: medicalPlaces } = await placesLib.Place.searchNearby({
            fields,
            locationRestriction: {
              center: { lat: opts.lat, lng: opts.lng },
              radius: 120,
            },
            includedTypes: ['medical_clinic', 'hospital', 'doctor', 'dental_clinic'],
            maxResultCount: 1,
          });
          if (medicalPlaces?.[0] && applyMatch(medicalPlaces[0])) {
            return { matched: true };
          }

          const { places: anyPlaces } = await placesLib.Place.searchNearby({
            fields,
            locationRestriction: {
              center: { lat: opts.lat, lng: opts.lng },
              radius: 80,
            },
            maxResultCount: 1,
          });
          if (anyPlaces?.[0] && applyMatch(anyPlaces[0])) {
            return { matched: true };
          }
        } catch (err) {
          recordErr(err);
        }
      }

      return { matched: false, errorDetail: lastError };
    },
    [placesLib, applyFetchedPlace, onChange, onAddressAutofill]
  );

  const handleExtractLink = async () => {
    const raw = value.mapUrl.trim();
    if (!raw) {
      setLinkStatus({ text: 'Paste a Google Maps share link or coordinates first.', isError: true });
      return;
    }

    setExtracting(true);
    setLinkStatus(null);
    try {
      let parsed = parseGoogleMapsUrl(raw);
      if (!parsed.isValidGoogleUrl) {
        setLinkStatus({
          text: 'Please enter a valid Google Maps URL (maps.app.goo.gl, google.com/maps, maps.google.com) or "lat, lng" coordinates.',
          isError: true,
        });
        return;
      }

      let resolvedTitle: string | undefined;
      let resolvedPlaceId: string | undefined = parsed.placeId;
      let resolveError: string | undefined;
      let cleanUrl = parsed.cleanUrl || raw;

      // Expand short links (maps.app.goo.gl, goo.gl/maps, g.co, share.google) via backend endpoint
      if (parsed.isShortLink) {
        try {
          const resp = await fetch(
            `/api/resolve-maps-link?url=${encodeURIComponent(cleanUrl)}`
          );
          const data = (await resp.json()) as {
            ok?: boolean;
            finalUrl?: string;
            title?: string;
            placeId?: string;
            extractedLat?: number;
            extractedLng?: number;
            error?: string;
          };

          if (resp.ok && data.ok) {
            if (data.finalUrl) {
              cleanUrl = data.finalUrl;
              const reparsed = parseGoogleMapsUrl(data.finalUrl);
              if (reparsed.isValidGoogleUrl && !reparsed.isShortLink) {
                parsed = reparsed;
                cleanUrl = reparsed.cleanUrl || data.finalUrl;
              }
            }
            if (data.placeId && !resolvedPlaceId) {
              resolvedPlaceId = data.placeId;
            }
            if (
              typeof parsed.lat !== 'number' &&
              typeof data.extractedLat === 'number' &&
              typeof data.extractedLng === 'number'
            ) {
              parsed = {
                ...parsed,
                lat: data.extractedLat,
                lng: data.extractedLng,
              };
            }
            if (data.title) {
              const stripped = data.title
                .replace(/\s*[·\-|]\s*Google Maps$/i, '')
                .replace(/\s*·\s*\d+(\.\d+)?\s*★.*$/i, '')
                .trim();
              if (stripped && stripped.toLowerCase() !== 'google maps') {
                resolvedTitle = stripped;
              }
            }
          } else if (data.error) {
            resolveError = data.error;
          }
        } catch (err) {
          resolveError = err instanceof Error ? err.message : 'Short-link expansion failed.';
        }
      }

      const finalPlaceId = parsed.placeId || resolvedPlaceId;
      const hasParsedCoords =
        typeof parsed.lat === 'number' && typeof parsed.lng === 'number';
      const queryText = parsed.placeQuery || resolvedTitle;

      // Apply coordinates right away if available
      if (hasParsedCoords) {
        onChange({
          mapUrl: cleanUrl,
          latitude: parsed.lat,
          longitude: parsed.lng,
          placeId: finalPlaceId,
        });
      }

      // Enrich address/city/area/placeId using Places API (works from Place ID, name query, or coordinates!)
      if (placesLib && (finalPlaceId || queryText || hasParsedCoords)) {
        const result = await lookupPlaceDetails({
          queryText,
          placeId: finalPlaceId,
          lat: parsed.lat,
          lng: parsed.lng,
          cleanUrl,
        });
        if (result.matched) {
          return;
        }
        if (result.errorDetail) {
          setLinkStatus({
            text: hasParsedCoords
              ? `Pinned coordinates (${parsed.lat!.toFixed(5)}, ${parsed.lng!.toFixed(5)}), but Google Places could not load details/photos: ${result.errorDetail}. Check that "Places API (New)" is enabled and allowed for this domain.`
              : `Could not extract Google Maps details: ${result.errorDetail}. Check that "Places API (New)" is enabled and allowed for this domain.`,
            isError: true,
          });
          return;
        }
      }

      if (hasParsedCoords) {
        if (queryText) {
          onAddressAutofill?.({ name: queryText });
        }
        setLinkStatus({
          text: `Extracted coordinates (${parsed.lat!.toFixed(5)}, ${parsed.lng!.toFixed(5)}), but no matching Google Place ID was found for photos/ratings. Try searching the clinic name below.`,
        });
        return;
      }

      if (parsed.isShortLink) {
        setLinkStatus({
          text: `Could not expand this short link automatically${
            resolveError ? ` (${resolveError})` : ''
          }. Search your clinic name below to pull details, ratings, and photos.`,
          isError: true,
        });
        return;
      }

      setLinkStatus({
        text: 'Link saved, but no coordinates or place name were found in it. Search your clinic name below to pull details, ratings, and photos.',
        isError: true,
      });
    } finally {
      setExtracting(false);
    }
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setLinkStatus({ text: 'Browser GPS is not available on this device.', isError: true });
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        onChange({
          mapUrl: value.mapUrl.trim() || buildGoogleMapsUrlFromCoords(lat, lng),
          latitude: lat,
          longitude: lng,
          placeId: value.placeId,
        });
        setLinkStatus({
          text: `Pinned current GPS coordinates (${lat.toFixed(5)}, ${lng.toFixed(5)}).`,
        });
        setGeoBusy(false);
      },
      () => {
        setLinkStatus({
          text: 'Could not read your device location. Please check location permissions or search manually.',
          isError: true,
        });
        setGeoBusy(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleClearPin = () => {
    onChange({
      mapUrl: '',
      latitude: undefined,
      longitude: undefined,
      placeId: undefined,
    });
    setLinkStatus(null);
  };

  const mapCenter = hasCoords
    ? { lat: value.latitude!, lng: value.longitude! }
    : DEFAULT_INDIA_CENTER;

  return (
    <div className="bg-background/80 border border-border rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-bold text-foreground flex items-center gap-2">
            <MapPin className="w-4 h-4 text-primary" />
            Google Maps Pin & Nearby Discovery Location
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Paste a Google Maps link, search your clinic address, or click the map pin so patients searching nearby can find and navigate to you.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleUseCurrentGps}
            disabled={geoBusy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground bg-card border border-border rounded-xl hover:bg-muted cursor-pointer disabled:opacity-60"
          >
            <Crosshair className="w-3.5 h-3.5 text-primary" />
            {geoBusy ? 'Locating...' : 'Use Current GPS'}
          </button>
          {(hasCoords || value.mapUrl) && (
            <button
              type="button"
              onClick={handleClearPin}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-muted-foreground bg-card border border-border rounded-xl hover:text-destructive cursor-pointer"
              title="Clear Google Maps location"
            >
              <X className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Paste Google Maps Link */}
      <div>
        <label className="block text-xs font-semibold text-foreground mb-1">
          Google Maps Link (optional)
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={value.mapUrl}
              onChange={(e) => onChange({ ...value, mapUrl: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleExtractLink();
                }
              }}
              placeholder="Paste https://maps.app.goo.gl/... or Google Maps link or lat, lng"
              className="w-full pl-9 pr-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
            />
          </div>
          <button
            type="button"
            disabled={extracting}
            onClick={() => void handleExtractLink()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-xl hover:opacity-90 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            {extracting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {extracting ? 'Extracting...' : 'Extract Location'}
          </button>
        </div>
      </div>

      {/* Live Google Places Search */}
      {mapsAvailable && (
        <PlacesSearchInput
          placesLib={placesLib}
          onSelectPlace={(p) => applyFetchedPlace(p)}
          onStatus={handleStatus}
        />
      )}

      {linkStatus && (
        <p
          className={`text-xs rounded-xl px-3 py-2 border ${
            linkStatus.isError
              ? 'bg-destructive/10 border-destructive/20 text-destructive'
              : 'bg-secondary/70 border-border text-secondary-foreground'
          }`}
        >
          {linkStatus.text}
        </p>
      )}

      {/* Interactive Map Picker */}
      {mapsAvailable ? (
        <div className="space-y-2">
          <div className="h-[280px] w-full rounded-xl overflow-hidden border border-border">
            <GoogleMap
              defaultCenter={mapCenter}
              defaultZoom={hasCoords ? 16 : 11}
              mapId="DEMO_MAP_ID"
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
              onClick={(ev) => {
                const ll = ev.detail.latLng;
                if (!ll) return;
                const lat = Number(ll.lat.toFixed(6));
                const lng = Number(ll.lng.toFixed(6));
                onChange({
                  mapUrl: value.mapUrl.trim() || buildGoogleMapsUrlFromCoords(lat, lng, value.placeId),
                  latitude: lat,
                  longitude: lng,
                  placeId: value.placeId,
                });
                setLinkStatus({ text: `Pin moved to (${lat.toFixed(5)}, ${lng.toFixed(5)}).` });
              }}
              style={{ width: '100%', height: '100%' }}
            >
              <MapCameraSync lat={value.latitude} lng={value.longitude} />
              {hasCoords && (
                <AdvancedMarker
                  position={{ lat: value.latitude!, lng: value.longitude! }}
                  draggable
                  onDragEnd={(ev) => {
                    const ll = ev.latLng;
                    if (!ll) return;
                    const lat = Number(ll.lat().toFixed(6));
                    const lng = Number(ll.lng().toFixed(6));
                    onChange({
                      mapUrl:
                        value.mapUrl.trim() ||
                        buildGoogleMapsUrlFromCoords(lat, lng, value.placeId),
                      latitude: lat,
                      longitude: lng,
                      placeId: value.placeId,
                    });
                    setLinkStatus({
                      text: `Pin adjusted to (${lat.toFixed(5)}, ${lng.toFixed(5)}).`,
                    });
                  }}
                >
                  <Pin background="#0F766E" borderColor="#115E59" glyphColor="#FFFFFF" />
                </AdvancedMarker>
              )}
            </GoogleMap>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-mono tabular-nums">
              {hasCoords
                ? `Pinned: ${value.latitude!.toFixed(5)}, ${value.longitude!.toFixed(5)} (drag pin or click map to fine-tune)`
                : 'Click anywhere on the map to drop your clinic pin'}
            </span>
            {hasCoords && (
              <a
                href={buildGoogleMapsUrlFromCoords(
                  value.latitude!,
                  value.longitude!,
                  value.placeId
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
              >
                Preview in Google Maps
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1">
              Latitude (optional)
            </label>
            <input
              type="number"
              step="0.000001"
              value={value.latitude ?? ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  latitude: e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
              placeholder="9.931200"
              className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1">
              Longitude (optional)
            </label>
            <input
              type="number"
              step="0.000001"
              value={value.longitude ?? ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  longitude: e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
              placeholder="76.267300"
              className="w-full px-3 py-2 text-sm bg-background border border-input rounded-xl font-mono"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function PlacesEnabledClinicLocationPicker(props: ClinicLocationPickerProps) {
  const placesLib = useMapsLibrary('places');
  return <ClinicLocationPickerCore {...props} placesLib={placesLib} mapsAvailable />;
}

export function ClinicLocationPicker(props: ClinicLocationPickerProps) {
  if (hasGoogleMapsKey()) {
    return <PlacesEnabledClinicLocationPicker {...props} />;
  }
  return <ClinicLocationPickerCore {...props} placesLib={null} mapsAvailable={false} />;
}
