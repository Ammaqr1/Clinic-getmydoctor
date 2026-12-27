/**
 * For clinics still without photos, uses Apify's Google Maps Scraper to get the clinic's
 * Google Maps photos (no Places API quota), uploads up to 3 to the `clinic-photos` bucket
 * and writes clinics.photo_urls. Needs APIFY_TOKEN, VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 *
 *   npx tsx scripts/import-apify-photos.ts --clinic <id>   # dry run for one clinic
 *   npx tsx scripts/import-apify-photos.ts --apply [--clinic <id>]
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const url = process.env.VITE_SUPABASE_URL!;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const apify = process.env.APIFY_TOKEN;
if (!url || !key || !apify) {
  console.error('Missing VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or APIFY_TOKEN in .env');
  process.exit(1);
}
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const only = args.includes('--clinic') ? args[args.indexOf('--clinic') + 1] : undefined;
const sb = createClient(url, key, { auth: { persistSession: false } });
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

async function scrape(placeId: string): Promise<string[]> {
  const res = await fetch(
    'https://api.apify.com/v2/acts/compass~crawler-google-places/run-sync-get-dataset-items',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apify}` },
      body: JSON.stringify({
        startUrls: [{ url: `https://www.google.com/maps/place/?q=place_id:${placeId}` }],
        maxImages: 3,
        maxCrawledPlacesPerSearch: 1,
        language: 'en',
        scrapeReviewsPersonalData: false,
      }),
      signal: AbortSignal.timeout(280_000),
    }
  );
  if (!res.ok) throw new Error(`Apify HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const items: { imageUrls?: string[]; imageUrl?: string }[] = await res.json();
  const urls = [...(items[0]?.imageUrls ?? []), ...(items[0]?.imageUrl ? [items[0].imageUrl] : [])];
  return [...new Set(urls)].slice(0, 3);
}

async function main() {
  let q = sb.from('clinics').select('id,name,place_id,photo_urls').not('place_id', 'is', null);
  if (only) q = q.eq('id', only);
  const { data, error } = await q;
  if (error) throw error;
  const todo = (data ?? []).filter((c) => !c.photo_urls || c.photo_urls.length === 0);
  console.log(`${todo.length} clinic(s) without photos${apply ? '' : ' (dry run)'}`);

  for (const c of todo) {
    try {
      const urls = await scrape(c.place_id);
      if (urls.length === 0) {
        console.log(`- ${c.name}: no photos found`);
        continue;
      }
      if (!apply) {
        console.log(`- ${c.name}: would save ${urls.length} photo(s)`);
        continue;
      }
      const stored: string[] = [];
      for (let i = 0; i < urls.length; i++) {
        // Ask Google's image host for a 1000px version to stay under the 2 MB bucket limit.
        const sized = urls[i].replace(/=[wsh]\d[^/?]*$/, '=w1000');
        const r = await fetch(sized, { signal: AbortSignal.timeout(20_000) });
        if (!r.ok) throw new Error(`photo ${i + 1}: HTTP ${r.status}`);
        const blob = await r.blob();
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
      console.log(`- ${c.name}: FAILED ${(e as Error).message}`);
    }
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
