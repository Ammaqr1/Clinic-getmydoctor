import { setup, type Ctx } from './_shared';
import { robotsTxt } from '../seo';

export const onRequestGet = async ({ env }: Ctx) => {
  setup(env);
  return new Response(await robotsTxt(), {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' },
  });
};
