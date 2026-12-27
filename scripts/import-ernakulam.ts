/**
 * Stage 2: filter + de-duplicate the Apify export and add new unclaimed clinics (with up to 3
 * photos each) to the public directory.
 *   npx tsx scripts/import-ernakulam.ts <raw.json>            # dry run
 *   npx tsx scripts/import-ernakulam.ts <raw.json> --apply
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const sb = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});
const [file] = process.argv.slice(2);
const apply = process.argv.includes('--apply');
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const digits = (s?: string) => (s ?? '').replace(/\D/g, '').slice(-10);
const norm = (s: string) =>
  s.toLowerCase().replace(/\b(clinic|hospital|centre|center|the|and|dr|pvt|ltd|multispeciality|speciality)\b/g, '').replace(/[^a-z0-9]/g, '');
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const km = (a: [number, number], b: [number, number]) => {
  const r = Math.PI / 180, dx = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) / 2) * r), dy = (b[0] - a[0]) * r;
  return Math.sqrt(dx * dx + dy * dy) * 6371;
};

const KEEP = /clinic|hospital|doctor|dent|physician|medical|polyclinic|ayurved|homeo|pediatric|paediatric|gyn|eye|ortho|skin|derma|physio|surgeon|cardio|neuro|urolog|psychiat|psycholog|oncolog|cancer|ent |ophthalm|nephro|endocrin|fertility|ivf|maternity|diabet|health care|healthcare|general practitioner|naturopath|siddha|unani/i;
const DROP = /veterinar|pet |animal|pharmac|supply|laborator|scan|optical|spa$|beauty|salon|hair salon|gym|yoga|school|college|insurance|blood bank|ambulance|funeral|taxi/i;

const SPEC: [RegExp, string][] = [
  [/dent|orthodont|endodont/i, 'Dental'], [/eye|ophthalm|optom/i, 'Ophthalmology'], [/skin|derma|cosmet|hair/i, 'Dermatology'],
  [/pediatric|paediatric|child/i, 'Pediatrics'], [/gyn|obstet|maternity|fertility|ivf/i, 'Gynecology & Obstetrics'],
  [/ortho|bone|joint/i, 'Orthopedics'], [/ent |ear|nose|throat/i, 'ENT'], [/cardio|heart/i, 'Cardiology'],
  [/neuro/i, 'Neurology'], [/psychiat|psycholog|mental|counsel/i, 'Psychiatry'], [/ayurved|siddha|unani|naturopath/i, 'Ayurveda'],
  [/homeo/i, 'Homeopathy'], [/physio/i, 'Physiotherapy'], [/urolog|nephro/i, 'Urology'], [/diabet|endocrin/i, 'Diabetology'],
  [/oncolog|cancer/i, 'Oncology'],
];

function hours(oh?: { day: string; hours: string }[]): string | null {
  if (!oh?.length) return null;
  const open = oh.filter((o) => !/closed/i.test(o.hours));
  if (!open.length) return null;
  const t = (h: string) => h.replace(/\u202f/g, ' ').replace(' to ', ' – ');
  if (open.every((o) => o.hours === open[0].hours)) {
    const days = open.length === 7 ? 'Daily' : `${open[0].day.slice(0, 3)}–${open[open.length - 1].day.slice(0, 3)}`;
    return `${days} · ${t(open[0].hours)}`;
  }
  return open.map((o) => `${o.day.slice(0, 3)} ${t(o.hours)}`).join(', ');
}

type Item = {
  title: string; placeId: string; address: string; city?: string; neighborhood?: string; phone?: string;
  website?: string; url?: string; categoryName?: string; categories?: string[]; permanentlyClosed?: boolean;
  temporarilyClosed?: boolean; location?: { lat: number; lng: number }; imageUrls?: string[]; openingHours?: { day: string; hours: string }[];
};

async function main() {
  const raw: Item[] = JSON.parse(readFileSync(file, 'utf8'));
  const { data: existing } = await sb.from('clinics').select('id,name,phone,place_id,latitude,longitude');
  const have = existing ?? [];
  let n = have.filter((c) => c.id.startsWith('cln_ernakulam_')).length;
  const { data: ref } = await sb.from('clinics').select('org_id,owner_id').eq('id', 'cln_kochi_15').single();

  const stats = { total: raw.length, notMedical: 0, closed: 0, outside: 0, dup: 0, noPhone: 0, added: 0 };
  const accepted: Item[] = [];
  const seen = [...have.map((c) => ({ name: norm(c.name), phone: digits(c.phone), pid: c.place_id, ll: c.latitude != null ? ([c.latitude, c.longitude] as [number, number]) : null }))];

  for (const x of raw) {
    const cats = [x.categoryName, ...(x.categories ?? [])].filter(Boolean).join(' | ');
    if (!x.placeId || !x.title || !x.location) continue;
    if (x.permanentlyClosed || x.temporarilyClosed) { stats.closed++; continue; }
    if (!KEEP.test(cats + ' ' + x.title) || DROP.test(x.categoryName ?? '')) { stats.notMedical++; continue; }
    const { lat, lng } = x.location;
    if (lat < 9.75 || lat > 10.3 || lng < 76.15 || lng > 76.95) { stats.outside++; continue; }
    if (!x.phone) { stats.noPhone++; continue; }
    const nm = norm(x.title), ph = digits(x.phone);
    const dup = seen.some((s) =>
      s.pid === x.placeId || (ph && s.phone === ph) || (nm.length > 3 && s.name === nm) ||
      (s.ll && km(s.ll, [lat, lng]) < 0.06 && (s.name.includes(nm) || nm.includes(s.name)))
    );
    if (dup) { stats.dup++; continue; }
    seen.push({ name: nm, phone: ph, pid: x.placeId, ll: [lat, lng] });
    accepted.push(x);
  }
  console.log(JSON.stringify(stats), `-> ${accepted.length} new clinic(s)${apply ? '' : ' (dry run)'}`);
  if (!apply) { accepted.slice(0, 15).forEach((x) => console.log(`  • ${x.title} | ${x.city} | ${x.categoryName}`)); return; }

  for (const x of accepted) {
    try {
      n++;
      const id = `cln_ernakulam_${String(n).padStart(3, '0')}`;
      const cats = [x.categoryName, ...(x.categories ?? [])].join(' ') + ' ' + x.title;
      const specialties = [...new Set(SPEC.filter(([re]) => re.test(cats)).map(([, s]) => s))];
      const stored: string[] = [];
      for (let i = 0; i < Math.min(3, (x.imageUrls ?? []).length); i++) {
        try {
          const r = await fetch(String(x.imageUrls![i]).replace(/=[wsh]\d[^/?]*$/, '=w1000'), { signal: AbortSignal.timeout(20000) });
          if (!r.ok) continue;
          const blob = await r.blob();
          const type = EXT[blob.type] ? blob.type : 'image/jpeg';
          const path = `${id}/${Date.now()}-${i}.${EXT[type]}`;
          const up = await sb.storage.from('clinic-photos').upload(path, blob, { contentType: type, cacheControl: '31536000' });
          if (!up.error) stored.push(sb.storage.from('clinic-photos').getPublicUrl(path).data.publicUrl);
        } catch { /* skip photo */ }
      }
      const city = (x.city || 'Ernakulam').split(',')[0].trim();
      const { error } = await sb.from('clinics').insert({
        id, org_id: ref!.org_id, owner_id: ref!.owner_id, name: x.title.replace(/`/g, "'"),
        slug: `${slugify(x.title)}-${slugify(city)}-${id.slice(-3)}`,
        address: x.address, city, area: x.neighborhood?.split(',')[0] || (x.city?.includes(',') ? x.city.split(',')[1].trim() : null), phone: x.phone!,
        specialties: specialties.length ? specialties : ['General Medicine'], languages: ['English', 'Malayalam'],
        opening_hours: hours(x.openingHours), map_url: x.url ?? null,
        website: x.website && !/linkedin|facebook|instagram|wa\.me/i.test(x.website) ? x.website : null,
        latitude: x.location!.lat, longitude: x.location!.lng, place_id: x.placeId,
        image_key: 'google', photo_urls: stored, is_published: true, verification_status: 'verified', is_claimed: false,
      });
      if (error) throw error;
      stats.added++;
      console.log(`+ ${x.title} (${city}) ${stored.length} photo(s)`);
    } catch (e) {
      n--;
      console.log(`! ${x.title}: ${(e as Error).message}`);
    }
  }
  console.log('added', stats.added);
}
main().catch((e) => { console.error(e); process.exit(1); });
