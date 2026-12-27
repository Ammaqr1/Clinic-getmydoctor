/**
 * Adds unclaimed clinics from an Apify Google Maps JSON export (path = argv[2]) to the
 * public directory, skipping duplicates (place_id / phone / name), and stores up to 3 photos.
 *   npx tsx scripts/add-ernakulam-clinics.ts <apify.json> <placeId>[,<placeId>...] --specialties "Dental;Dermatology"
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const sb = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});
const [file, ids] = process.argv.slice(2);
const picks = ids.split(',');
const specMap: Record<string, string[]> = JSON.parse(process.env.SPECS || '{}');
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const digits = (s?: string) => (s ?? '').replace(/\D/g, '').slice(-10);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function hours(oh?: { day: string; hours: string }[]): string | null {
  if (!oh?.length) return null;
  const open = oh.filter((o) => !/closed/i.test(o.hours));
  if (!open.length) return null;
  const same = open.every((o) => o.hours === open[0].hours);
  const t = (h: string) => h.replace(/\u202f/g, ' ').replace(' to ', ' – ');
  if (same) {
    const days = open.length === 7 ? 'Daily' : `${open[0].day.slice(0, 3)}–${open[open.length - 1].day.slice(0, 3)}`;
    return `${days} · ${t(open[0].hours)}`;
  }
  return open.map((o) => `${o.day.slice(0, 3)} ${t(o.hours)}`).join(', ');
}

async function main() {
  const items = JSON.parse(readFileSync(file, 'utf8'));
  const { data: existing } = await sb.from('clinics').select('id,name,phone,place_id');
  const { data: ref } = await sb.from('clinics').select('org_id,owner_id').eq('id', 'cln_kochi_15').single();
  let n = (existing ?? []).filter((c) => c.id.startsWith('cln_ernakulam_')).length;

  for (const pid of picks) {
    const x = items.find((i: { placeId: string }) => i.placeId === pid);
    if (!x) { console.log(`- ${pid}: not in export`); continue; }
    const dup = (existing ?? []).find(
      (c) => c.place_id === pid || norm(c.name) === norm(x.title) || (digits(c.phone) && digits(c.phone) === digits(x.phone))
    );
    if (dup) { console.log(`- ${x.title}: DUPLICATE of ${dup.name}, skipped`); continue; }

    n++;
    const id = `cln_ernakulam_${String(n).padStart(2, '0')}`;
    const area = x.neighborhood?.split(',')[0] || x.city;
    const stored: string[] = [];
    for (let i = 0; i < Math.min(3, (x.imageUrls ?? []).length); i++) {
      const r = await fetch(String(x.imageUrls[i]).replace(/=[wsh]\d[^/?]*$/, '=w1000'));
      if (!r.ok) continue;
      const blob = await r.blob();
      const type = EXT[blob.type] ? blob.type : 'image/jpeg';
      const path = `${id}/${Date.now()}-${i}.${EXT[type]}`;
      const up = await sb.storage.from('clinic-photos').upload(path, blob, { contentType: type, cacheControl: '31536000' });
      if (up.error) throw up.error;
      stored.push(sb.storage.from('clinic-photos').getPublicUrl(path).data.publicUrl);
    }
    const website = x.website && !/linkedin|facebook|instagram/i.test(x.website) ? x.website : null;
    const { error } = await sb.from('clinics').insert({
      id, org_id: ref!.org_id, owner_id: ref!.owner_id, name: x.title.replace(/`/g, "'"),
      slug: `${slugify(x.title)}-${slugify(x.city)}-${id.slice(-2)}`,
      address: x.address, city: x.city, area, phone: x.phone,
      specialties: specMap[pid] ?? ['General Medicine'], languages: ['English', 'Malayalam'],
      opening_hours: hours(x.openingHours), map_url: x.url, website,
      latitude: x.location?.lat, longitude: x.location?.lng, place_id: pid,
      image_key: 'google', photo_urls: stored,
      is_published: true, verification_status: 'verified', is_claimed: false,
    });
    if (error) throw error;
    console.log(`- ${x.title} (${x.city}): added as ${id} with ${stored.length} photo(s)`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
