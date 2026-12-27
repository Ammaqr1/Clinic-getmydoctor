import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, Loader2, Sparkles, Star, Upload, X } from 'lucide-react';
import { MAX_CLINIC_PHOTOS, isStoredClinicPhoto } from '../lib/clinicPhotos';
import {
  CLINIC_IMAGE_PRESETS,
  getClinicImage,
  isCustomImageKey,
  isGoogleImageKey,
} from '../lib/assets';
import { hasGoogleMapsKey } from '../lib/mapsUtils';
import {
  GooglePlaceRatingsBatchFetcher,
  type GooglePlaceRatingState,
} from './GoogleRatingFetcher';

type PhotoMode = 'google' | 'custom' | 'preset';

function inferMode(imageKey: string): PhotoMode {
  if (isGoogleImageKey(imageKey)) return 'google';
  if (isCustomImageKey(imageKey)) return 'custom';
  return 'preset';
}

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxW = 960;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is unavailable in this browser.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function ClinicCoverPhotoPicker({
  imageKey,
  placeId,
  onChange,
  photoUrls,
  onPhotoUrlsChange,
}: {
  imageKey: string;
  placeId?: string;
  onChange: (nextKey: string) => void;
  /** Selected gallery photos (index 0 = cover). Google URLs are copied to Supabase on save. */
  photoUrls: string[];
  onPhotoUrlsChange: (next: string[]) => void;
}) {
  const inferredMode: PhotoMode = photoUrls.length > 0 ? 'google' : inferMode(imageKey);
  const [selectedMode, setSelectedMode] = useState<PhotoMode>(inferredMode);
  const mode = selectedMode;
  const [googleStateMap, setGoogleStateMap] = useState<Record<string, GooglePlaceRatingState>>({});
  const [uploadError, setUploadError] = useState('');
  const [customUrlInput, setCustomUrlInput] = useState(
    isCustomImageKey(imageKey) && imageKey.startsWith('http') ? imageKey : ''
  );
  const fileRef = useRef<HTMLInputElement | null>(null);

  const trimmedPlaceId = (placeId || '').trim();
  // Once photos are saved in Supabase, don't hit Google again unless the owner asks.
  const hasSavedPhotos = photoUrls.some(isStoredClinicPhoto);
  const [refetchRequested, setRefetchRequested] = useState(false);
  const showGoogleGrid = !hasSavedPhotos || refetchRequested;
  // After a save, pending Google URLs become stored URLs: collapse back to the saved view.
  const hadPending = useRef(false);
  const hasPending = photoUrls.some((u) => !isStoredClinicPhoto(u));
  useEffect(() => {
    if (hadPending.current && !hasPending && photoUrls.length > 0) setRefetchRequested(false);
    hadPending.current = hasPending;
  }, [hasPending, photoUrls.length]);
  const placeIds = useMemo(
    () => (trimmedPlaceId && showGoogleGrid ? [trimmedPlaceId] : []),
    [trimmedPlaceId, showGoogleGrid]
  );

  const handleGoogleResult = useCallback((pid: string, next: GooglePlaceRatingState) => {
    setGoogleStateMap((prev) => ({ ...prev, [pid]: next }));
  }, []);

  const googleState = trimmedPlaceId ? googleStateMap[trimmedPlaceId] : undefined;
  const googlePhotos = googleState?.photos ?? [];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    try {
      if (!file.type.startsWith('image/')) {
        throw new Error('Please choose a valid JPG, PNG, or WebP image.');
      }
      const dataUrl = await compressImageToDataUrl(file);
      setCustomUrlInput('');
      onPhotoUrlsChange([]);
      onChange(dataUrl);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to load image.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-background/60 p-4">
      <GooglePlaceRatingsBatchFetcher placeIds={placeIds} onResult={handleGoogleResult} />

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-foreground">
            Clinic Cover Photo &amp; Card Carousel
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Automatically uses your Google Maps photos as a live carousel, or choose a custom
            photo or built-in preset.
          </p>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setSelectedMode('google');
            onChange('google');
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
            mode === 'google'
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-border bg-card text-foreground hover:border-primary/50'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Google Maps Photos (Carousel)
        </button>
        <button
          type="button"
          onClick={() => {
            setSelectedMode('custom');
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
            mode === 'custom'
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-border bg-card text-foreground hover:border-primary/50'
          }`}
        >
          <Upload className="w-3.5 h-3.5" />
          Upload / Custom URL
        </button>
        <button
          type="button"
          onClick={() => {
            setSelectedMode('preset');
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
            mode === 'preset'
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-border bg-card text-foreground hover:border-primary/50'
          }`}
        >
          <ImagePlus className="w-3.5 h-3.5" />
          Built-in Presets
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Mode Content */}
      {mode === 'google' && photoUrls.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-foreground">
            Selected photos ({photoUrls.length}/{MAX_CLINIC_PHOTOS})
          </p>
          <div className="flex gap-2.5">
            {photoUrls.map((url, i) => (
              <div
                key={url}
                className={`relative w-28 aspect-[4/3] rounded-xl overflow-hidden border-2 ${
                  i === 0 ? 'border-primary' : 'border-border'
                }`}
              >
                <img src={url} alt={`Selected photo ${i + 1}`} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                {i === 0 ? (
                  <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold">
                    Cover
                  </span>
                ) : (
                  <button
                    type="button"
                    title="Make cover"
                    onClick={() => onPhotoUrlsChange([url, ...photoUrls.filter((u) => u !== url)])}
                    className="absolute top-1 left-1 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer"
                  >
                    <Star className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  title="Remove"
                  onClick={() => onPhotoUrlsChange(photoUrls.filter((u) => u !== url))}
                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {mode === 'google' && !showGoogleGrid && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3">
          <p className="text-[11px] text-muted-foreground">
            These photos are saved in your clinic&apos;s storage. No need to fetch from Google
            again unless you want to change them.
          </p>
          <button
            type="button"
            onClick={() => setRefetchRequested(true)}
            disabled={!trimmedPlaceId || !hasGoogleMapsKey()}
            className="px-3 py-1.5 text-xs font-medium rounded-xl border border-border bg-background hover:bg-muted cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Fetch photos from Google again
          </button>
        </div>
      )}

      {mode === 'google' && showGoogleGrid && (
        <div className="space-y-2.5">
          {hasSavedPhotos && (
            <button
              type="button"
              onClick={() => setRefetchRequested(false)}
              className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
            >
              ← Back to saved photos only
            </button>
          )}
          {!hasGoogleMapsKey() ? (
            <p className="text-xs text-destructive rounded-xl bg-destructive/10 border border-destructive/20 p-3">
              Google Maps API key (<span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span>) is
              not configured, so live Google photos cannot be fetched.
            </p>
          ) : !trimmedPlaceId ? (
            <p className="text-xs text-muted-foreground rounded-xl bg-card border border-border p-3">
              Select or paste a Google Maps location link above to preview and pick the clinic&apos;s
              Google photos.
            </p>
          ) : !googleState || googleState.loading ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground p-3 rounded-xl bg-card border border-border">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              Fetching photos from Google Maps...
            </div>
          ) : googlePhotos.length > 0 ? (
            <>
              <p className="text-[11px] text-muted-foreground">
                Pick up to {MAX_CLINIC_PHOTOS} photos. The first one is the cover (card DP); use the
                star to change it. Selected photos are saved to your clinic&apos;s storage when you
                click Update.
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {googlePhotos.map((photo, idx) => {
                  const pos = photoUrls.indexOf(photo.url);
                  const selected = pos >= 0;
                  return (
                    <button
                      key={`${photo.url}-${idx}`}
                      type="button"
                      onClick={() => {
                        if (selected) {
                          onPhotoUrlsChange(photoUrls.filter((u) => u !== photo.url));
                        } else if (photoUrls.length >= MAX_CLINIC_PHOTOS) {
                          setUploadError(`You can select up to ${MAX_CLINIC_PHOTOS} photos. Deselect one first.`);
                          return;
                        } else {
                          onPhotoUrlsChange([...photoUrls, photo.url]);
                        }
                        setUploadError('');
                        onChange('google');
                      }}
                      className={`relative aspect-[4/3] rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                        selected
                          ? 'border-primary ring-2 ring-primary/25'
                          : 'border-border hover:border-primary/50'
                      }`}
                    >
                      <img
                        src={photo.url}
                        alt={`Google Maps photo ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      {selected && (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold inline-flex items-center gap-0.5 shadow-sm">
                          <Check className="w-2.5 h-2.5" />
                          {pos === 0 ? 'Cover' : pos + 1}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {uploadError && (
                <p className="text-[11px] font-medium text-destructive">{uploadError}</p>
              )}
            </>
          ) : googleState.errorMsg ? (
            <p className="text-xs text-destructive rounded-xl bg-destructive/10 border border-destructive/20 p-3">
              {googleState.errorMsg}
            </p>
          ) : (
            <div className="text-xs text-muted-foreground rounded-xl bg-card border border-border p-3 space-y-1">
              <p className="font-medium text-foreground">
                Google returned 0 photos for{' '}
                {googleState.displayName ? (
                  <span>&ldquo;{googleState.displayName}&rdquo;</span>
                ) : (
                  'this listing'
                )}
                {typeof googleState.rating === 'number'
                  ? ` (${googleState.rating.toFixed(1)}★${
                      typeof googleState.userRatingCount === 'number'
                        ? ` · ${googleState.userRatingCount.toLocaleString('en-IN')} reviews`
                        : ''
                    })`
                  : ''}
                .
              </p>
              <p>
                Either this Google listing has no photos uploaded yet, or the pasted link matched a
                bare address pin instead of the clinic&apos;s Google Business Profile. Try searching
                the clinic name directly in the Google Maps search box above.
              </p>
              <p className="text-[11px] font-mono opacity-80">Place ID: {trimmedPlaceId}</p>
            </div>
          )}
        </div>
      )}

      {mode === 'preset' && (
        <div className="grid grid-cols-3 gap-2.5">
          {CLINIC_IMAGE_PRESETS.map((preset) => {
            const selected = imageKey === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                onClick={() => {
                  onPhotoUrlsChange([]);
                  onChange(preset.key);
                }}
                className={`relative aspect-[4/3] rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                  selected
                    ? 'border-primary ring-2 ring-primary/25'
                    : 'border-border hover:border-primary/50'
                }`}
              >
                <img
                  src={preset.src}
                  alt={preset.label}
                  className="w-full h-full object-cover"
                />
                <span className="absolute inset-x-0 bottom-0 px-2 py-1 text-[10px] font-medium text-white bg-gradient-to-t from-black/70 to-transparent text-left truncate">
                  {preset.label}
                </span>
                {selected && (
                  <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-sm">
                    <Check className="w-3 h-3" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {mode === 'custom' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="url"
              value={customUrlInput}
              onChange={(e) => setCustomUrlInput(e.target.value)}
              placeholder="Paste a direct HTTPS image URL..."
              className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-card border border-input rounded-xl"
            />
            <button
              type="button"
              onClick={() => {
                const trimmed = customUrlInput.trim();
                if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
                  setUploadError('Please enter a valid http:// or https:// image URL.');
                  return;
                }
                setUploadError('');
                onPhotoUrlsChange([]);
                onChange(trimmed);
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-xl border border-border bg-card hover:bg-muted cursor-pointer"
            >
              Use URL
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="px-3 py-1.5 text-xs font-medium rounded-xl border border-border bg-card hover:bg-muted cursor-pointer inline-flex items-center gap-1"
            >
              <Upload className="w-3 h-3" />
              Upload File
            </button>
          </div>

          {uploadError && <p className="text-[11px] font-medium text-destructive">{uploadError}</p>}

          {isCustomImageKey(imageKey) && (
            <div className="flex items-center gap-3 pt-1">
              <img
                src={getClinicImage(imageKey)}
                alt="Custom clinic cover preview"
                referrerPolicy="no-referrer"
                className="w-24 aspect-[4/3] rounded-xl object-cover border border-border"
              />
              <div className="text-xs text-muted-foreground">
                Custom cover photo selected. Click <strong className="text-foreground">Save</strong>{' '}
                to apply it across listing and detail cards.
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
