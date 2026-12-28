// Server-side SEO: sitemap.xml, robots.txt, and per-page <head> tags + crawlable HTML for
// clinic and city pages. The React app still takes over in the browser.

// Runtime-neutral (Node + Cloudflare Workers): no Node imports, config is injected.
export let SITE_URL = 'https://getmydoctor.in';
let SB_URL: string | undefined;
let SB_KEY: string | undefined;

export function configureSeo(c: { siteUrl?: string; supabaseUrl?: string; supabaseKey?: string }) {
  SITE_URL = (c.siteUrl || 'https://getmydoctor.in').replace(/\/$/, '');
  SB_URL = c.supabaseUrl;
  SB_KEY = c.supabaseKey;
}

interface SeoClinic {
  id: string; slug: string; name: string; address: string; city: string; area: string | null;
  phone: string; specialties: string[]; opening_hours: string | null; website: string | null;
  latitude: number | null; longitude: number | null; photo_urls: string[] | null; updated_at: string;
}

let cache: { at: number; clinics: SeoClinic[] } | null = null;

async function loadClinics(): Promise<SeoClinic[]> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.clinics;
  if (!SB_URL || !SB_KEY) return cache?.clinics ?? [];
  const all: SeoClinic[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const res = await fetch(
      `${SB_URL}/rest/v1/clinics?select=id,slug,name,address,city,area,phone,specialties,opening_hours,website,latitude,longitude,photo_urls,updated_at&is_published=eq.true&verification_status=eq.verified&order=created_at.desc`,
      { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, Range: `${from}-${from + 999}` } }
    );
    if (!res.ok) break;
    const rows = (await res.json()) as SeoClinic[];
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  if (all.length > 0 || !cache) cache = { at: Date.now(), clinics: all };
  return cache!.clinics;
}

const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const citySlug = (c: string) => c.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export async function robotsTxt(): Promise<string> {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /clinic/',
    'Disallow: /app/',
    'Disallow: /auth',
    'Disallow: /api/',
    '',
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    '',
  ].join('\n');
}

export async function sitemapXml(): Promise<string> {
  const clinics = await loadClinics();
  const cities = [...new Set(clinics.map((c) => c.city))];
  const urls = [
    `<url><loc>${SITE_URL}/</loc></url>`,
    `<url><loc>${SITE_URL}/clinics</loc></url>`,
    ...cities.map((c) => `<url><loc>${SITE_URL}/clinics/in/${citySlug(c)}</loc></url>`),
    ...clinics.map(
      (c) => `<url><loc>${SITE_URL}/c/${esc(c.slug)}</loc><lastmod>${c.updated_at.slice(0, 10)}</lastmod></url>`
    ),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

interface Page { title: string; description: string; canonical: string; image?: string; jsonLd?: unknown[]; body: string; status?: number }

async function buildPage(pathname: string): Promise<Page | null> {
  const clinics = await loadClinics();

  let m = pathname.match(/^\/c\/([^/]+)\/?$/);
  if (m) {
    const c = clinics.find((x) => x.slug === decodeURIComponent(m![1]));
    if (!c) return { title: 'Clinic not found | GetMyDoctor', description: 'This clinic page is not available.', canonical: SITE_URL + pathname, body: '', status: 404 };
    const where = [c.area, c.city].filter(Boolean).join(', ');
    const spec = c.specialties?.slice(0, 3).join(', ');
    const image = c.photo_urls?.[0];
    return {
      title: `${c.name}, ${where} – Book Appointment | GetMyDoctor`,
      description: `${c.name} in ${where}${spec ? ` – ${spec}` : ''}. Address, phone number, timings and online booking.`.slice(0, 300),
      canonical: `${SITE_URL}/c/${c.slug}`,
      image,
      jsonLd: [
        {
          '@context': 'https://schema.org', '@type': 'MedicalClinic', name: c.name,
          url: `${SITE_URL}/c/${c.slug}`, telephone: c.phone, image: c.photo_urls?.length ? c.photo_urls : undefined,
          address: { '@type': 'PostalAddress', streetAddress: c.address, addressLocality: c.city, addressRegion: 'Kerala', addressCountry: 'IN' },
          geo: c.latitude != null && c.longitude != null ? { '@type': 'GeoCoordinates', latitude: c.latitude, longitude: c.longitude } : undefined,
          sameAs: c.website ? [c.website] : undefined,
          medicalSpecialty: undefined,
        },
        {
          '@context': 'https://schema.org', '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Clinics', item: `${SITE_URL}/clinics` },
            { '@type': 'ListItem', position: 2, name: c.city, item: `${SITE_URL}/clinics/in/${citySlug(c.city)}` },
            { '@type': 'ListItem', position: 3, name: c.name, item: `${SITE_URL}/c/${c.slug}` },
          ],
        },
      ],
      body: `<main><h1>${esc(c.name)}</h1><p>${esc(c.address)}</p><p>Phone: ${esc(c.phone)}</p>${c.opening_hours ? `<p>Timings: ${esc(c.opening_hours)}</p>` : ''}${spec ? `<p>Specialties: ${esc(c.specialties.join(', '))}</p>` : ''}<p><a href="/clinics/in/${citySlug(c.city)}">More clinics in ${esc(c.city)}</a> · <a href="/clinics">All clinics</a></p></main>`,
    };
  }

  m = pathname.match(/^\/clinics\/in\/([^/]+)\/?$/);
  if (m) {
    const slug = m[1].toLowerCase();
    const list = clinics.filter((c) => citySlug(c.city) === slug);
    if (list.length === 0) return { title: 'Clinics not found | GetMyDoctor', description: 'No clinics found here.', canonical: SITE_URL + pathname, body: '', status: 404 };
    const city = list[0].city;
    return {
      title: `Best Clinics & Doctors in ${city} (${list.length}) – Book Online | GetMyDoctor`,
      description: `Find ${list.length} clinics in ${city}, Ernakulam: dental, skin, pediatric, eye and general clinics with address, phone number and timings. Book appointments online.`,
      canonical: `${SITE_URL}/clinics/in/${slug}`,
      jsonLd: [{
        '@context': 'https://schema.org', '@type': 'ItemList', name: `Clinics in ${city}`,
        itemListElement: list.slice(0, 100).map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE_URL}/c/${c.slug}`, name: c.name })),
      }],
      body: `<main><h1>Clinics in ${esc(city)}</h1><ul>${list.map((c) => `<li><a href="/c/${esc(c.slug)}">${esc(c.name)}</a> – ${esc(c.area || c.city)} · ${esc(c.specialties.slice(0, 3).join(', '))}</li>`).join('')}</ul></main>`,
    };
  }

  if (pathname === '/clinics' || pathname === '/clinics/') {
    const cities = [...new Set(clinics.map((c) => c.city))];
    return {
      title: `Find Clinics & Doctors in Ernakulam, Kochi – Book Online | GetMyDoctor`,
      description: `Browse ${clinics.length} verified clinics across Ernakulam district. Compare specialties, timings and phone numbers, and book outpatient appointments online.`,
      canonical: `${SITE_URL}/clinics`,
      body: `<main><h1>Clinics in Ernakulam</h1><h2>By area</h2><ul>${cities.map((c) => `<li><a href="/clinics/in/${citySlug(c)}">Clinics in ${esc(c)}</a></li>`).join('')}</ul><h2>All clinics</h2><ul>${clinics.map((c) => `<li><a href="/c/${esc(c.slug)}">${esc(c.name)}</a>, ${esc(c.city)}</li>`).join('')}</ul></main>`,
    };
  }
  return null;
}

/** Returns the template HTML with SEO tags and crawlable content injected, or null if not an SEO page. */
export async function renderSeoPage(pathname: string, template: string): Promise<{ html: string; status: number } | null> {
  const p = await buildPage(pathname).catch(() => null);
  if (!p) return null;
  const tags = [
    `<link rel="canonical" href="${esc(p.canonical)}" />`,
    `<meta property="og:url" content="${esc(p.canonical)}" />`,
    `<meta property="og:site_name" content="GetMyDoctor" />`,
    p.image ? `<meta property="og:image" content="${esc(p.image)}" />` : '',
    p.status === 404 ? '<meta name="robots" content="noindex" />' : '',
    ...(p.jsonLd ?? []).map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`),
  ].join('\n    ');
  let html = template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(p.title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/, `$1${esc(p.description)}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${esc(p.title)}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${esc(p.description)}$2`)
    .replace('</head>', `    ${tags}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root">${p.body}</div>`);
  if (p.image) html = html.replace('content="summary_large_image"', 'content="summary_large_image"');
  return { html, status: p.status ?? 200 };
}
