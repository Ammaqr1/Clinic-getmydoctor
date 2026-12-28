import { configureSeo, renderSeoPage } from '../seo';

export interface Env {
  ASSETS: { fetch: (req: Request | string) => Promise<Response> };
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SITE_URL?: string;
}
export type Ctx = { request: Request; env: Env };

export function setup(env: Env) {
  configureSeo({
    siteUrl: env.SITE_URL,
    supabaseUrl: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
    supabaseKey: env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY,
  });
}

/** Serves the built index.html with SEO tags + crawlable content for this path. */
export async function seoPage({ request, env }: Ctx): Promise<Response> {
  setup(env);
  const url = new URL(request.url);
  const shell = await env.ASSETS.fetch(new Request(new URL('/', url).toString()));
  const template = await shell.text();
  const page = await renderSeoPage(url.pathname, template).catch(() => null);
  if (!page) return new Response(template, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return new Response(page.html, {
    status: page.status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=300, s-maxage=3600',
    },
  });
}
