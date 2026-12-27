import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Image as ImageIcon, Loader2 } from 'lucide-react';
import {
  CLINIC_IMAGES,
  getClinicImage,
  getGooglePhotoStartIndex,
  isGoogleImageKey,
} from '../lib/assets';
import type { GooglePlacePhoto } from './GoogleRatingFetcher';

interface SlideItem {
  url: string;
  authorName?: string;
  authorUri?: string;
  isGoogle: boolean;
}

export function ClinicPhotoCarousel({
  imageKey,
  alt,
  googlePhotos,
  photoUrls,
  className = '',
  imgClassName = '',
  compact = false,
  onLoadGooglePhotos,
  loadingGooglePhotos = false,
}: {
  imageKey?: string;
  alt: string;
  googlePhotos?: GooglePlacePhoto[];
  /** Photos stored in Supabase (cover first). Takes priority over live Google photos. */
  photoUrls?: string[];
  className?: string;
  imgClassName?: string;
  compact?: boolean;
  onLoadGooglePhotos?: () => void;
  loadingGooglePhotos?: boolean;
}) {
  const slides: SlideItem[] = useMemo(() => {
    if (photoUrls && photoUrls.length > 0) {
      return photoUrls.map((url) => ({ url, isGoogle: false }));
    }
    const useGoogle =
      isGoogleImageKey(imageKey) && Array.isArray(googlePhotos) && googlePhotos.length > 0;

    if (useGoogle) {
      const start = getGooglePhotoStartIndex(imageKey);
      const safeStart = start < googlePhotos.length ? start : 0;
      const ordered = [
        ...googlePhotos.slice(safeStart),
        ...googlePhotos.slice(0, safeStart),
      ];
      return ordered.map((p) => ({
        url: p.url,
        authorName: p.authorName,
        authorUri: p.authorUri,
        isGoogle: true,
      }));
    }

    return [
      {
        url: getClinicImage(imageKey),
        isGoogle: false,
      },
    ];
  }, [imageKey, googlePhotos, photoUrls]);

  const [index, setIndex] = useState(0);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setIndex(0);
  }, [imageKey, googlePhotos?.length, photoUrls?.length]);

  const total = slides.length;
  const safeIndex = total > 0 ? index % total : 0;
  const current = slides[safeIndex];
  const displaySrc =
    current && !failedUrls[current.url] ? current.url : CLINIC_IMAGES.bengaluru;

  const goPrev = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIndex((prev) => (prev - 1 + total) % total);
  };

  const goNext = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIndex((prev) => (prev + 1) % total);
  };

  return (
    <div className={`absolute inset-0 w-full h-full overflow-hidden bg-muted group/carousel ${className}`}>
      <img
        src={displaySrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => {
          if (current && !failedUrls[current.url]) {
            setFailedUrls((prev) => ({ ...prev, [current.url]: true }));
          }
        }}
        className={`w-full h-full object-cover ${imgClassName}`}
      />

      {total > 1 && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous photo"
            className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-background/85 text-foreground border border-border/70 shadow-sm flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover/carousel:opacity-100 focus:opacity-100 transition-opacity hover:bg-background cursor-pointer z-10"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Next photo"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-background/85 text-foreground border border-border/70 shadow-sm flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover/carousel:opacity-100 focus:opacity-100 transition-opacity hover:bg-background cursor-pointer z-10"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <div
            className={`absolute ${
              compact ? 'bottom-2 right-2' : 'bottom-3 right-3'
            } px-2 py-0.5 rounded-full bg-black/55 text-white text-[10px] font-mono tabular-nums backdrop-blur-[2px] pointer-events-none z-10`}
          >
            {safeIndex + 1} / {total}
          </div>
        </>
      )}

      {current?.isGoogle && current.authorName && !failedUrls[current.url] && (
        <span
          className={`absolute ${
            compact ? 'bottom-2 left-2 max-w-[65%]' : 'bottom-3 left-3 max-w-[70%]'
          } truncate px-2 py-0.5 rounded-full bg-black/55 text-white/95 text-[10px] backdrop-blur-[2px] pointer-events-none z-10`}
        >
          Google · {current.authorName}
        </span>
      )}

      {!current?.isGoogle && !photoUrls?.length && isGoogleImageKey(imageKey) && onLoadGooglePhotos && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onLoadGooglePhotos();
          }}
          disabled={loadingGooglePhotos}
          className={`absolute ${
            compact ? 'bottom-2 right-2 px-2 py-1 text-[10px]' : 'bottom-3 right-3 px-2.5 py-1.5 text-xs'
          } inline-flex items-center gap-1.5 rounded-lg bg-black/65 hover:bg-black/80 text-white font-medium backdrop-blur-[3px] border border-white/15 cursor-pointer disabled:cursor-wait transition-colors z-10`}
        >
          {loadingGooglePhotos ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <ImageIcon className="w-3 h-3" />
          )}
          {loadingGooglePhotos ? 'Loading…' : 'Load Google photos'}
        </button>
      )}
    </div>
  );
}
