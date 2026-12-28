import { resolveGoogleMapsLink } from '../../maps-resolver';

export const onRequestGet = async ({ request }: { request: Request }) => {
  const raw = (new URL(request.url).searchParams.get('url') || '').trim();
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (!raw || raw.length > 1000) return json({ ok: false, error: 'Missing or invalid url parameter.' }, 400);
  const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    return json({ ok: true, ...(await resolveGoogleMapsLink(normalized)) });
  } catch (err) {
    return json({ ok: false, error: err instanceof Error ? err.message : 'Unable to expand Google Maps link.' }, 400);
  }
};
