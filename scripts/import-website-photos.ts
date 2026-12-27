/**
 * For clinics with no photos, reads the clinic's own website (clinics.website), picks up to 3
 * real photos (og:image first, then large <img> tags), uploads them to the `clinic-photos`
 * bucket and writes clinics.photo_urls. Needs VITE_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.
 *
 *   npx tsx scripts/import-website-photos.ts            # dry run
 *   npx tsx scripts/import-website-photos.ts --apply [--clinic <id>]
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const url = process.env.VITE_SUPABASE_URL!;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const only = args.includes('--clinic') ? args[args.indexOf('--clinic') + 1] : undefined;
const sb = createClient(url, key, { auth: { persistSession: false } });

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const BAD = /logo|icon|favicon|sprite|avatar|placeholder|banner-ad|pixel|loader|payment|badge|\.svg|\.gif|\.ico/i;
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; ClinicPhotoImporter/1.0)' };

async function get(u: string, ms = 15000): Promise<Response> {
  return fetch(u, { headers: UA, signal: AbortSignal.timeout(ms), redirect: 'follow' });
}

function candidates(html: string, base: string): string[] {
  const out: string[] = [];
  const add = (raw?: string) => {
    if (!raw) return;
    try {
      const abs = new URL(raw.trim().replace(/&amp;/g, '&'), base).href;
      if (/^https?:/i.test(abs) && !BAD.test(abs) && !out.includes(abs)) out.push(abs);
    } catch {
      /* ignore bad url */
    }
  };
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*>/gi)) {
    add(m[0].match(/content=["']([^"']+)["']/i)?.[1]);
  }
  for (const m of html.matchAll(/<img[^>]+>/gi)) {
    const tag = m[0];
    const w = Number(tag.match(/\bwidth=["']?(\d+)/i)?.[1] ?? 999);
    if (w < 200) continue;
    add(tag.match(/\b(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i)?.[1]);
  }
  return out;
}

async function main() {
  let q = sb.from('clinics').select('id,name,website,photo_urls').not('website', 'is', null);
  if (only) q = q.eq('id', only);
  const { data, error } = await q;
  if (error) throw error;
  const todo = (data ?? []).filter(
    (c) => c.website && (!c.photo_urls || c.photo_urls.length === 0)
  );
  console.log(`${todo.length} clinic(s) with a website and no photos${apply ? '' : ' (dry run)'}`);

  for (const c of todo) {
    try {
      const page = await get(c.website);
      if (!page.ok) throw new Error(`site HTTP ${page.status}`);
      const found = candidates(await page.text(), page.url);
      const images: { blob: Blob; type: string }[] = [];
      for (const u of found) {
        if (images.length >= 3) break;
        try {
          const r = await get(u);
          if (!r.ok) continue;
          const blob = await r.blob();
          if (!EXT[blob.type] || blob.size < 20_000 || blob.size > 2_000_000) continue;
          images.push({ blob, type: blob.type });
        } catch {
          /* skip this image */
        }
      }
      if (images.length === 0) {
        console.log(`- ${c.name}: no usable photos on ${c.website}`);
        continue;
      }
      if (!apply) {
        console.log(`- ${c.name}: would save ${images.length} photo(s)`);
        continue;
      }
      const stored: string[] = [];
      for (let i = 0; i < images.length; i++) {
        const path = `${c.id}/${Date.now()}-${i}.${EXT[images[i].type]}`;
        const up = await sb.storage.from('clinic-photos').upload(path, images[i].blob, {
          contentType: images[i].type,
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
