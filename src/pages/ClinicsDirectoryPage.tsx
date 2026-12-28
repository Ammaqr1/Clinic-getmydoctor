import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Crosshair,
  ExternalLink,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { supabase } from '../lib/supabase';
import { camelize } from '../lib/mappers';
import { useAuth } from '../context/AuthContext';
import { Navbar } from '../components/Navbar';
import { PatientWorkspaceLayout } from '../components/PatientWorkspaceLayout';
import { ClinicPhotoCarousel } from '../components/ClinicPhotoCarousel';
import { PaginationControls } from '../components/PaginationControls';
import { formatINR, todayISTDate } from '../lib/bookingEngine';
import {
  buildGoogleMapsDirectionsUrl,
  distanceKm,
  formatDistance,
  hasGoogleMapsKey,
  isQuotaError,
} from '../lib/mapsUtils';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { ClinicsMapView, type ClinicMapItem } from '../components/ClinicsMapView';
import {
  getCachedGooglePlace,
  GoogleRatingRevealButton,
  PlatformRatingInline,
  type GooglePlaceRatingState,
} from '../components/GoogleRatingFetcher';
import { fetchClinicReviewSummaries, type ClinicReviewSummary } from '../lib/reviewStats';
import type { Clinic, DoctorClinic, Session } from '../types/clinicq';

const DIRECTORY_PAGE_SIZE = 9;

function AreaSearchBox({
  onSelectOrigin,
  onClear,
  activeLabel,
}: {
  onSelectOrigin: (origin: { lat: number; lng: number; label: string }) => void;
  onClear: () => void;
  activeLabel?: string;
}) {
  const placesLib = useMapsLibrary('places');
  const [input, setInput] = useState('');
  const { suggestions, isLoading, resetSession } = useAutocompleteSuggestions(input, {
    includedRegionCodes: ['in'],
  });

  const handlePick = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const place = suggestion.placePrediction.toPlace();
      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });
        if (!place.location) return;
        onSelectOrigin({
          lat: place.location.lat(),
          lng: place.location.lng(),
          label: place.displayName || place.formattedAddress || suggestion.placePrediction.text.text,
        });
        setInput('');
        resetSession();
      } catch (err) {
        isQuotaError(err);
      }
    },
    [placesLib, onSelectOrigin, resetSession]
  );

  return (
    <div className="relative flex-1 min-w-[220px]">
      <Navigation className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
      <input
        type="text"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder={
          activeLabel
            ? `Near: ${activeLabel} (type to change)`
            : 'Or search area / neighborhood (e.g., Edappally, Kochi, Bandra)...'
        }
        className="w-full pl-8 pr-8 py-2 text-xs bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
      />
      {isLoading ? (
        <Loader2 className="w-3.5 h-3.5 text-primary animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
      ) : activeLabel ? (
        <button
          type="button"
          onClick={onClear}
          title="Clear location filter"
          className="text-muted-foreground hover:text-foreground absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      ) : null}

      {suggestions.length > 0 && (
        <ul className="absolute left-0 right-0 top-full mt-1 z-30 bg-card border border-border rounded-xl divide-y divide-border shadow-lift max-h-52 overflow-y-auto">
          {suggestions.map((s) => {
            const pred = s.placePrediction;
            if (!pred) return null;
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => void handlePick(s)}
                  className="w-full text-left px-3 py-2 text-xs hover:bg-muted flex items-start gap-2 cursor-pointer"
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

export function ClinicsDirectoryPage() {
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [doctors, setDoctors] = useState<DoctorClinic[]>([]);
  const [todaySessions, setTodaySessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [googleRatings, setGoogleRatings] = useState<Record<string, GooglePlaceRatingState>>({});
  const [platformRatings, setPlatformRatings] = useState<Record<string, ClinicReviewSummary>>({});
  const handleGoogleRatingLoaded = useCallback(
    (placeId: string, state: GooglePlaceRatingState) => {
      setGoogleRatings((prev) => ({ ...prev, [placeId]: state }));
    },
    []
  );

  const [searchText, setSearchText] = useState('');
  const [selectedCity, setSelectedCity] = useState('All');
  const { city: cityParam } = useParams<{ city?: string }>();
  const [selectedSpecialty, setSelectedSpecialty] = useState('All');
  const [selectedLanguage, setSelectedLanguage] = useState('All');
  const [maxFee, setMaxFee] = useState<number>(5000);
  const [availableTodayOnly, setAvailableTodayOnly] = useState(false);

  const [userOrigin, setUserOrigin] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [radiusKm, setRadiusKm] = useState<number>(0); // 0 = Any distance (sorted nearest-first)
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [page, setPage] = useState(1);

  const mapsReady = hasGoogleMapsKey();

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const today = todayISTDate();
        const [clinicRes, docRes, sessRes] = await Promise.all([
          supabase
            .from('clinics')
            .select('*')
            .eq('is_published', true)
            .eq('verification_status', 'verified')
            .order('created_at', { ascending: false })
            .limit(1000),
          supabase.from('doctor_clinics').select('*').eq('is_active', true).limit(1000),
          supabase.from('sessions').select('*').eq('date', today).eq('status', 'open').limit(500),
        ]);
        if (clinicRes.error) throw clinicRes.error;
        if (docRes.error) throw docRes.error;
        if (sessRes.error) throw sessRes.error;
        if (!active) return;
        const loadedClinics = camelize<Clinic[]>(clinicRes.data ?? []);
        setClinics(loadedClinics);
        setDoctors(camelize<DoctorClinic[]>(docRes.data ?? []));
        setTodaySessions(camelize<Session[]>(sessRes.data ?? []));
        fetchClinicReviewSummaries(loadedClinics.map((c) => c.id)).then((summaries) => {
          if (active) setPlatformRatings(summaries);
        });
      } catch (err) {
        console.error('Failed to load clinic directory:', err);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  // /clinics/in/:city (crawlable city pages) pre-selects that city once clinics load.
  useEffect(() => {
    if (!cityParam || clinics.length === 0) return;
    const slugOf = (c: string) => c.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const match = clinics.find((c) => slugOf(c.city) === cityParam.toLowerCase());
    if (match) setSelectedCity(match.city);
  }, [cityParam, clinics]);

  const handleFindNearby = () => {
    setGeoError('');
    if (!navigator.geolocation) {
      setGeoError('Browser geolocation is unavailable on this device.');
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserOrigin({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Your current location',
        });
        if (radiusKm === 0) {
          setRadiusKm(25);
        }
        setSelectedCity('All');
        setViewMode('map');
        setGeoBusy(false);
      },
      () => {
        setGeoError('Unable to access your GPS location. You can search an area name beside it.');
        setGeoBusy(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const cities = useMemo(
    () => ['All', ...Array.from(new Set(clinics.map((c) => c.city).filter(Boolean)))],
    [clinics]
  );

  const specialties = useMemo(() => {
    const all = new Set<string>();
    clinics.forEach((c) => c.specialties.forEach((s) => s?.trim() && all.add(s.trim())));
    doctors.forEach((d) => d.specialty?.trim() && all.add(d.specialty.trim()));
    return ['All', ...Array.from(all).sort((a, b) => a.localeCompare(b))];
  }, [clinics, doctors]);

  const languages = useMemo(() => {
    const all = new Set<string>();
    clinics.forEach((c) => c.languages.forEach((l) => all.add(l)));
    return ['All', ...Array.from(all)];
  }, [clinics]);

  const todayClinicIds = useMemo(
    () => new Set(todaySessions.filter((s) => s.bookedCount < s.capacity).map((s) => s.clinicId)),
    [todaySessions]
  );

  const clinicItems: ClinicMapItem[] = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list: ClinicMapItem[] = [];

    for (const c of clinics) {
      const clinicDocs = doctors.filter((d) => d.clinicId === c.id);
      if (selectedCity !== 'All' && c.city !== selectedCity) continue;
      if (
        selectedSpecialty !== 'All' &&
        !c.specialties.includes(selectedSpecialty) &&
        !clinicDocs.some((d) => d.specialty === selectedSpecialty)
      ) {
        continue;
      }
      if (selectedLanguage !== 'All' && !c.languages.includes(selectedLanguage)) continue;
      if (availableTodayOnly && !todayClinicIds.has(c.id)) continue;
      if (clinicDocs.length > 0 && !clinicDocs.some((d) => d.fee <= maxFee)) continue;
      if (q) {
        const hay = [
          c.name,
          c.city,
          c.area || '',
          c.address,
          c.specialties.join(' '),
          ...clinicDocs.map((d) => `${d.doctorName} ${d.specialty} ${d.qualifications || ''}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const dist =
        userOrigin && typeof c.latitude === 'number' && typeof c.longitude === 'number'
          ? distanceKm(userOrigin.lat, userOrigin.lng, c.latitude, c.longitude)
          : null;

      if (userOrigin && radiusKm > 0) {
        if (dist === null || dist > radiusKm) continue;
      }

      const minFee =
        clinicDocs.length > 0 ? Math.min(...clinicDocs.map((d) => d.fee)) : null;

      const gState = c.placeId
        ? googleRatings[c.placeId] ?? getCachedGooglePlace(c.placeId)
        : undefined;
      const pState = platformRatings[c.id];
      list.push({
        clinic: c,
        distanceKm: dist,
        minFee,
        doctorCount: clinicDocs.length,
        hasToday: todayClinicIds.has(c.id),
        googleRating:
          gState && typeof gState.rating === 'number'
            ? { rating: gState.rating, userRatingCount: gState.userRatingCount }
            : undefined,
        platformRating: pState && pState.count > 0 ? pState : undefined,
      });
    }

    if (userOrigin) {
      list.sort((a, b) => {
        const da = typeof a.distanceKm === 'number' ? a.distanceKm : Number.POSITIVE_INFINITY;
        const db = typeof b.distanceKm === 'number' ? b.distanceKm : Number.POSITIVE_INFINITY;
        return da - db;
      });
    }

    return list;
  }, [
    clinics,
    doctors,
    searchText,
    selectedCity,
    selectedSpecialty,
    selectedLanguage,
    maxFee,
    availableTodayOnly,
    todayClinicIds,
    userOrigin,
    radiusKm,
    googleRatings,
    platformRatings,
  ]);

  // Reset back to page 1 whenever filters or sort origin change
  useEffect(() => {
    setPage(1);
  }, [
    searchText,
    selectedCity,
    selectedSpecialty,
    selectedLanguage,
    maxFee,
    availableTodayOnly,
    userOrigin,
    radiusKm,
  ]);

  const paginatedClinicItems = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(clinicItems.length / DIRECTORY_PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * DIRECTORY_PAGE_SIZE;
    return clinicItems.slice(start, start + DIRECTORY_PAGE_SIZE);
  }, [clinicItems, page]);

  const resetAllFilters = () => {
    setSearchText('');
    setSelectedCity('All');
    setSelectedSpecialty('All');
    setSelectedLanguage('All');
    setMaxFee(5000);
    setAvailableTodayOnly(false);
    setUserOrigin(null);
    setRadiusKm(0);
    setGeoError('');
    setPage(1);
  };

  const { user, portalMode } = useAuth();
  const showPatientSidebar = Boolean(user && portalMode !== 'clinic');

  const directoryBody = (
    <div className={showPatientSidebar ? 'space-y-8' : 'max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8'}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        {!showPatientSidebar && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary mb-1">
              Clinic Directory
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-foreground tracking-tight">
              Find a Clinic
            </h1>
            <p className="text-sm text-muted-foreground mt-1.5">
              Find nearby clinics on Google Maps or filter verified clinics by city, specialty, doctor, or fee.
            </p>
          </div>
        )}

        {/* List / Map toggle */}
        <div className="inline-flex items-center p-1 bg-card border border-border rounded-xl shadow-soft">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              viewMode === 'list'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Cards
          </button>
          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              viewMode === 'map'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            Map & List
          </button>
        </div>
      </div>

      {/* Filter + Nearby Bar */}
      <div className="bg-card border border-border rounded-2xl p-5 shadow-soft space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search clinic name, area, specialty, or doctor..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              aria-label="Filter by city"
              className="w-full px-3 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c === 'All' ? 'All Cities' : c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={selectedSpecialty}
              onChange={(e) => setSelectedSpecialty(e.target.value)}
              aria-label="Filter by specialty"
              className="w-full px-3 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {specialties.map((s) => (
                <option key={s} value={s}>
                  {s === 'All' ? 'All Specialties' : s}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              aria-label="Filter by language"
              className="w-full px-3 py-2.5 text-sm bg-background border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {languages.map((l) => (
                <option key={l} value={l}>
                  {l === 'All' ? 'All Languages' : l}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Nearby Location Row */}
        <div className="pt-3 border-t border-border flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleFindNearby}
            disabled={geoBusy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-secondary-foreground bg-secondary border border-border rounded-xl hover:opacity-90 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Crosshair className="w-3.5 h-3.5 text-primary" />
            {geoBusy ? 'Locating you...' : 'Nearby Clinics (Use My Location)'}
          </button>

          {mapsReady && (
            <AreaSearchBox
              activeLabel={userOrigin?.label}
              onSelectOrigin={(origin) => {
                setUserOrigin(origin);
                if (radiusKm === 0) setRadiusKm(25);
                setSelectedCity('All');
                setViewMode('map');
                setGeoError('');
              }}
              onClear={() => {
                setUserOrigin(null);
                setRadiusKm(0);
              }}
            />
          )}

          {userOrigin && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Radius:</span>
              <select
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                aria-label="Filter by distance radius"
                className="px-2.5 py-1.5 text-xs bg-background border border-input rounded-xl font-mono tabular-nums"
              >
                <option value={5}>Within 5 km</option>
                <option value={10}>Within 10 km</option>
                <option value={25}>Within 25 km</option>
                <option value={0}>Any distance (nearest first)</option>
              </select>
              {!mapsReady && (
                <button
                  type="button"
                  onClick={() => {
                    setUserOrigin(null);
                    setRadiusKm(0);
                  }}
                  className="text-xs text-muted-foreground hover:text-foreground underline cursor-pointer"
                >
                  Clear location
                </button>
              )}
            </div>
          )}
        </div>

        {geoError && (
          <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-xl px-3 py-2">
            {geoError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-border">
          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={availableTodayOnly}
                onChange={(e) => setAvailableTodayOnly(e.target.checked)}
                className="rounded border-input accent-primary"
              />
              Available today
            </label>

            <div className="flex items-center gap-3 text-sm text-foreground">
              <span>Max consultation fee:</span>
              <select
                value={maxFee}
                onChange={(e) => setMaxFee(Number(e.target.value))}
                className="px-2.5 py-1 text-sm bg-background border border-input rounded-lg font-mono tabular-nums"
              >
                <option value={5000}>Any</option>
                <option value={500}>Up to ₹500</option>
                <option value={800}>Up to ₹800</option>
                <option value={1200}>Up to ₹1,200</option>
              </select>
            </div>
          </div>

          <p className="text-xs text-muted-foreground font-mono tabular-nums">
            {clinicItems.length} {clinicItems.length === 1 ? 'clinic' : 'clinics'} shown
            {userOrigin
              ? radiusKm > 0
                ? ` within ${radiusKm} km`
                : ' · sorted nearest first'
              : ''}
          </p>
        </div>
      </div>

      {/* Interactive Map View */}
      {!loading && viewMode === 'map' && (
        <ClinicsMapView items={clinicItems} userOrigin={userOrigin} />
      )}

      {/* Results */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-card border border-border rounded-2xl p-5 animate-pulse shadow-soft"
            >
              <div className="aspect-[4/3] bg-muted rounded-xl mb-4" />
              <div className="h-5 bg-muted rounded w-3/4 mb-2" />
              <div className="h-4 bg-muted rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : clinicItems.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-10 text-center shadow-soft">
          <h2 className="font-display text-lg font-semibold text-foreground mb-2">
            No matching verified clinics
          </h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto mb-6">
            {userOrigin && radiusKm > 0
              ? `No verified clinics found within ${radiusKm} km of ${userOrigin.label}. Try expanding the distance radius or switching to Any distance.`
              : 'Try clearing your search filters, or sign in to Clinic Setup to register a clinic or load the sample Indian clinic network.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {userOrigin && radiusKm > 0 && (
              <button
                type="button"
                onClick={() => setRadiusKm(0)}
                className="px-4 py-2 text-sm font-semibold text-secondary-foreground bg-secondary border border-border rounded-xl hover:opacity-90 cursor-pointer"
              >
                Show Any Distance
              </button>
            )}
            <button
              type="button"
              onClick={resetAllFilters}
              className="px-4 py-2 text-sm font-medium text-foreground bg-background border border-border rounded-xl hover:bg-muted cursor-pointer"
            >
              Reset Filters
            </button>
            <Link
              to="/clinic/settings"
              className="px-4 py-2 text-sm font-semibold text-primary-foreground bg-primary rounded-xl hover:opacity-90"
            >
              Clinic Setup
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {paginatedClinicItems.map(({ clinic, distanceKm: dist, minFee, doctorCount, hasToday, platformRating }) => {
              const cachedGoogle = clinic.placeId
                ? googleRatings[clinic.placeId] ?? getCachedGooglePlace(clinic.placeId)
                : undefined;
              return (
                <div
                  key={clinic.id}
                  className="group bg-card border border-border rounded-2xl overflow-hidden shadow-soft hover:border-primary/60 transition-all flex flex-col"
                >
                  <Link to={`/c/${clinic.slug}`} className="relative aspect-[4/3] bg-muted overflow-hidden block">
                    <ClinicPhotoCarousel
                      imageKey={clinic.imageKey}
            photoUrls={clinic.photoUrls}
                      alt={clinic.name}
                      googlePhotos={cachedGoogle?.photos}
                      compact
                      imgClassName="group-hover:scale-[1.02] transition-transform duration-200"
                    />
                  </Link>
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <p className="text-xs text-muted-foreground">
                          {clinic.city}
                          {clinic.area ? ` · ${clinic.area}` : ''}
                          {hasToday ? ' · Open today' : ''}
                          {clinic.isClaimed === false ? (
                            <span className="text-warning font-medium"> · Unclaimed</span>
                          ) : null}
                        </p>
                        {typeof dist === 'number' && (
                          <span className="text-xs font-mono tabular-nums font-semibold text-primary shrink-0">
                            {formatDistance(dist)}
                          </span>
                        )}
                      </div>
                      <Link to={`/c/${clinic.slug}`}>
                        <h2 className="font-display text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
                          {clinic.name}
                        </h2>
                      </Link>
                      {((platformRating && platformRating.count > 0) || clinic.placeId) && (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          {platformRating && platformRating.count > 0 && (
                            <PlatformRatingInline
                              avg={platformRating.avg}
                              count={platformRating.count}
                              showLabel
                            />
                          )}
                          {clinic.placeId && (
                            <GoogleRatingRevealButton
                              placeId={clinic.placeId}
                              mapsFallbackUrl={buildGoogleMapsDirectionsUrl(clinic)}
                              compact
                              onLoaded={(state) => handleGoogleRatingLoaded(clinic.placeId!, state)}
                            />
                          )}
                        </div>
                      )}
                      <p className="text-sm text-muted-foreground mt-1">
                        {clinic.specialties.join(' · ')}
                      </p>
                      <p className="text-xs text-muted-foreground mt-2">
                        {doctorCount} {doctorCount === 1 ? 'doctor' : 'doctors'} ·{' '}
                        {clinic.languages.join(', ')}
                      </p>
                    </div>

                    <div className="mt-4 pt-3 border-t border-border space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-muted-foreground inline-flex items-center gap-1 truncate">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          {clinic.address}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-primary shrink-0">
                          {minFee !== null && minFee !== undefined ? `From ${formatINR(minFee)}` : 'View'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <a
                          href={buildGoogleMapsDirectionsUrl(clinic)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary font-medium"
                        >
                          Directions
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <Link
                          to={`/c/${clinic.slug}`}
                          className={`font-semibold hover:underline underline-offset-4 ${
                            clinic.isClaimed === false ? 'text-warning' : 'text-primary'
                          }`}
                        >
                          {clinic.isClaimed === false ? 'Request booking →' : 'Book visit →'}
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <PaginationControls
            totalItems={clinicItems.length}
            page={page}
            pageSize={DIRECTORY_PAGE_SIZE}
            onPageChange={(nextPage) => {
              setPage(nextPage);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </div>
      )}
    </div>
  );

  if (showPatientSidebar) {
    return (
      <PatientWorkspaceLayout
        title="Find a Clinic"
        subtitle="Find nearby clinics on Google Maps or filter verified clinics by city, specialty, doctor, or fee."
        requireAuth={false}
      >
        {directoryBody}
      </PatientWorkspaceLayout>
    );
  }

  return (
    <>
      <Navbar />
      {directoryBody}
    </>
  );
}
