import { setup, type Ctx } from './_shared';
import { sitemapXml } from '../seo';

export const onRequestGet = async ({ env }: Ctx) => {
  setup(env);
  return new Response(await sitemapXml(), {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' },
  });
};
