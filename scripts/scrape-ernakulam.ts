/**
 * Stage 1: scrape clinics across Ernakulam district with Apify (capped spend), save raw JSON.
 *   npx tsx scripts/scrape-ernakulam.ts <out.json> [maxUsd=3.5] [perSearch=20]
 */
import 'dotenv/config';
import { writeFileSync } from 'node:fs';

const token = process.env.APIFY_TOKEN!;
const [out, usd = '3.5', per = '20'] = process.argv.slice(2);
const TOWNS = [
  'Ernakulam city', 'Edappally', 'Kakkanad', 'Vyttila', 'Kaloor', 'Palarivattom', 'Thrippunithura',
  'Thrikkakara', 'Kalamassery', 'Aluva', 'Angamaly', 'North Paravur', 'Perumbavoor', 'Muvattupuzha',
  'Kothamangalam', 'Piravom', 'Kolenchery', 'Mattancherry', 'Fort Kochi', 'Cheranalloor', 'Maradu',
];
const input = {
  searchStringsArray: [] as string[],
  locationQuery: undefined as string | undefined,
  maxCrawledPlacesPerSearch: Number(per),
  maxImages: 3,
  language: 'en',
  scrapeReviewsPersonalData: false,
};
const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const body = {
    ...input,
    searchStringsArray: TOWNS.map((t) => `clinic in ${t}, Ernakulam, Kerala`),
    locationQuery: undefined,
  };
  const res = await fetch(
    `https://api.apify.com/v2/acts/compass~crawler-google-places/runs?maxTotalChargeUsd=${usd}`,
    { method: 'POST', headers: H, body: JSON.stringify(body) }
  );
  if (!res.ok) throw new Error(`start failed ${res.status}: ${await res.text()}`);
  const run = (await res.json()).data;
  console.log('run', run.id);
  let st = run.status;
  while (['READY', 'RUNNING'].includes(st)) {
    await sleep(15000);
    const r = (await (await fetch(`https://api.apify.com/v2/actor-runs/${run.id}`, { headers: H })).json()).data;
    st = r.status;
    console.log(st, 'cost so far $', r.usageTotalUsd);
  }
  const items = await (await fetch(`https://api.apify.com/v2/datasets/${run.defaultDatasetId}/items?clean=true`, { headers: H })).json();
  writeFileSync(out, JSON.stringify(items));
  console.log(`${st}: ${items.length} places saved`);
}
main().catch((e) => { console.error(e); process.exit(1); });
