import { supabase } from './supabase';

export const CLINIC_PHOTO_BUCKET = 'clinic-photos';
export const MAX_CLINIC_PHOTOS = 3;

function storagePrefix(): string {
  return supabase.storage.from(CLINIC_PHOTO_BUCKET).getPublicUrl('x').data.publicUrl.slice(0, -1);
}

export function isStoredClinicPhoto(url: string): boolean {
  return url.startsWith(storagePrefix());
}

function pathFromUrl(url: string): string {
  return decodeURIComponent(url.slice(storagePrefix().length));
}

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * Copies any not-yet-stored photo (e.g. a Google Maps URL) into the Supabase Storage
 * bucket under `<clinicId>/`, and returns public URLs in the same order (index 0 = cover).
 * Previously stored files that are no longer selected are removed (best effort).
 */
export async function persistClinicPhotos(
  clinicId: string,
  selected: string[],
  previous: string[] = []
): Promise<string[]> {
  const urls = selected.slice(0, MAX_CLINIC_PHOTOS);
  const result: string[] = [];

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    if (isStoredClinicPhoto(url)) {
      result.push(url);
      continue;
    }
    let blob: Blob;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      blob = await res.blob();
    } catch {
      throw new Error(`Could not download photo ${i + 1} from Google Maps. Please try again.`);
    }
    const type = EXT[blob.type] ? blob.type : 'image/jpeg';
    const path = `${clinicId}/${Date.now()}-${i}.${EXT[type]}`;
    const { error } = await supabase.storage
      .from(CLINIC_PHOTO_BUCKET)
      .upload(path, blob, { contentType: type, cacheControl: '31536000', upsert: false });
    if (error) throw new Error(`Photo upload failed: ${error.message}`);
    result.push(supabase.storage.from(CLINIC_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl);
  }

  const stale = previous.filter((p) => isStoredClinicPhoto(p) && !result.includes(p)).map(pathFromUrl);
  if (stale.length > 0) {
    await supabase.storage.from(CLINIC_PHOTO_BUCKET).remove(stale).catch(() => undefined);
  }
  return result;
}
