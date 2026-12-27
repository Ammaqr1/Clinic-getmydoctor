/**
 * Bulk-copies up to 3 Google Maps photos per clinic into the Supabase `clinic-photos` bucket
 * and writes the public URLs to clinics.photo_urls. Clinics that already have photos are skipped.
 *
 * Needs in .env: VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VITE_GOOGLE_MAPS_API_KEY
 *
 *   npx tsx scripts/import-clinic-photos.ts                 # dry run, lists what would happen
 *   npx tsx scripts/import-clinic-photos.ts --apply         # do it for all clinics
 *   npx tsx scripts/import-clinic-photos.ts --apply --clinic cln_kochi_15 --max 3
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const url = process.env.VITE_SUPABASE_URL!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const mapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
if (!url || !serviceKey || !mapsKey) {
  console.error('Missing VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or VITE_GOOGLE_MAPS_API_KEY in .env');
  process.exit(1);
}

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const only = args.includes('--clinic') ? args[args.indexOf('--clinic') + 1] : undefined;
const max = Math.min(3, Number(args.includes('--max') ? args[args.indexOf('--max') + 1] : 3) || 3);

const sb = createClient(url, serviceKey, { auth: { persistSession: false } });
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch with retry/backoff on 429/5xx (Google rate limits). */
async function fetchRetry(u: string, init?: RequestInit, tries = 5): Promise<Response> {
  let res = await fetch(u, init);
  for (let t = 1; t < tries && (res.status === 429 || res.status >= 500); t++) {
    await sleep(2000 * 2 ** t);
    res = await fetch(u, init);
  }
  return res;
}

async function main() {
  let q = sb.from('clinics').select('id,name,place_id,photo_urls').not('place_id', 'is', null);
  if (only) q = q.eq('id', only);
  const { data, error } = await q;
  if (error) throw error;
  const todo = (data ?? []).filter((c) => !c.photo_urls || c.photo_urls.length === 0);
  console.log(`${todo.length} clinic(s) without photos${apply ? '' : ' (dry run, pass --apply)'}`);

  for (const c of todo) {
    try {
      const res = await fetchRetry(`https://places.googleapis.com/v1/places/${c.place_id}`, {
        headers: { 'X-Goog-Api-Key': mapsKey!, 'X-Goog-FieldMask': 'photos' },
      });
      if (!res.ok) throw new Error(`Places API ${res.status}`);
      const photos: { name: string }[] = ((await res.json()).photos ?? []).slice(0, max);
      if (photos.length === 0) {
        console.log(`- ${c.name}: Google has no photos`);
        continue;
      }
      if (!apply) {
        console.log(`- ${c.name}: would save ${photos.length} photo(s)`);
        continue;
      }
      const stored: string[] = [];
      for (let i = 0; i < photos.length; i++) {
        const img = await fetchRetry(
          `https://places.googleapis.com/v1/${photos[i].name}/media?maxWidthPx=1000&key=${mapsKey}`
        );
        await sleep(1000);
        if (!img.ok) throw new Error(`photo ${i + 1}: HTTP ${img.status}`);
        const blob = await img.blob();
        const type = EXT[blob.type] ? blob.type : 'image/jpeg';
        const path = `${c.id}/${Date.now()}-${i}.${EXT[type]}`;
        const up = await sb.storage.from('clinic-photos').upload(path, blob, {
          contentType: type,
          cacheControl: '31536000',
        });
        if (up.error) throw up.error;
        stored.push(sb.storage.from('clinic-photos').getPublicUrl(path).data.publicUrl);
      }
      const { error: uErr } = await sb
        .from('clinics')
        .update({ photo_urls: stored, image_key: 'google' })
        .eq('id', c.id);
      if (uErr) throw uErr;
      console.log(`- ${c.name}: saved ${stored.length} photo(s)`);
    } catch (e) {
      console.error(`- ${c.name}: FAILED ${(e as Error).message}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
