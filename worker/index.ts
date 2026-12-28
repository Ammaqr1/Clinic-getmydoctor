// Cloudflare Worker entry: SEO routes + map-link resolver; everything else is the static site.
import { configureSeo, renderSeoPage, robotsTxt, sitemapXml } from '../seo';
import { resolveGoogleMapsLink } from '../maps-resolver';

interface Env {
  ASSETS: { fetch: (req: Request | string) => Promise<Response> };
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SITE_URL?: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    configureSeo({
      siteUrl: env.SITE_URL,
      supabaseUrl: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
      supabaseKey: env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY,
    });

    if (request.method === 'GET') {
      if (pathname === '/robots.txt') {
        return new Response(await robotsTxt(), {
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' },
        });
      }
      if (pathname === '/sitemap.xml') {
        return new Response(await sitemapXml(), {
          headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' },
        });
      }
      if (pathname === '/api/resolve-maps-link') {
        const raw = (url.searchParams.get('url') || '').trim();
        if (!raw || raw.length > 1000) return json({ ok: false, error: 'Missing or invalid url parameter.' }, 400);
        try {
          return json({ ok: true, ...(await resolveGoogleMapsLink(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)) });
        } catch (err) {
          return json({ ok: false, error: err instanceof Error ? err.message : 'Unable to expand Google Maps link.' }, 400);
        }
      }
      if (/^\/(c\/[^/]+|clinics(\/in\/[^/]+)?)\/?$/.test(pathname)) {
        const shell = await env.ASSETS.fetch(new Request(new URL('/', url).toString()));
        const template = await shell.text();
        const page = await renderSeoPage(pathname, template).catch(() => null);
        if (page) {
          return new Response(page.html, {
            status: page.status,
            headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300, s-maxage=3600' },
          });
        }
        return new Response(template, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
    }
    return env.ASSETS.fetch(request);
  },
};
