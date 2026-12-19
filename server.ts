import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_SHORT_AND_MAPS_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'g.co',
  'share.google',
  'maps.google.com',
]);

function isAllowedGoogleHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (ALLOWED_SHORT_AND_MAPS_HOSTS.has(host)) return true;
  // Allow google.com, www.google.com, google.co.in, maps.google.co.in, etc.
  return /^(?:www\.|maps\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$/.test(host);
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function extractMetaTag(html: string, key: string): string | undefined {
  const re1 = new RegExp(
    `<meta[^>]+(?:property|name|itemprop)=["']${key}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["']${key}["']`,
    'i'
  );
  const m = html.match(re1) || html.match(re2);
  return m?.[1] ? decodeHtmlEntities(m[1].trim()) : undefined;
}

async function resolveGoogleMapsLink(inputUrl: string): Promise<{
  finalUrl: string;
  title?: string;
  description?: string;
  extractedLat?: number;
  extractedLng?: number;
}> {
  let current = new URL(inputUrl);
  if (!['http:', 'https:'].includes(current.protocol) || !isAllowedGoogleHost(current.hostname)) {
    throw new Error('Only Google Maps URLs are supported.');
  }

  let finalRes: Response | null = null;
  for (let hop = 0; hop < 6; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; GetMyDoctor/1.0)',
          Accept: 'text/html,application/xhtml+xml,*/*',
        },
      });
      clearTimeout(timer);

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) {
          finalRes = res;
          break;
        }
        const nextUrl = new URL(loc, current);
        if (
          !['http:', 'https:'].includes(nextUrl.protocol) ||
          !isAllowedGoogleHost(nextUrl.hostname)
        ) {
          throw new Error('Redirect target is outside Google Maps domains.');
        }
        current = nextUrl;
        continue;
      }

      finalRes = res;
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  const finalUrl = current.toString();
  let title: string | undefined;
  let description: string | undefined;
  let extractedLat: number | undefined;
  let extractedLng: number | undefined;

  if (finalRes && finalRes.ok) {
    const ctype = finalRes.headers.get('content-type') || '';
    if (ctype.includes('text/html')) {
      const html = (await finalRes.text()).slice(0, 80000);
      title = extractMetaTag(html, 'og:title');
      description = extractMetaTag(html, 'og:description');

      const ogUrl = extractMetaTag(html, 'og:url');
      if (ogUrl && isAllowedGoogleHost(new URL(ogUrl).hostname)) {
        const pinInOg = ogUrl.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
        if (pinInOg) {
          extractedLat = Number(pinInOg[1]);
          extractedLng = Number(pinInOg[2]);
        }
      }

      if (extractedLat === undefined || extractedLng === undefined) {
        const staticMapMatch = html.match(/center=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/i);
        if (staticMapMatch) {
          extractedLat = Number(staticMapMatch[1]);
          extractedLng = Number(staticMapMatch[2]);
        }
      }

      if (extractedLat === undefined || extractedLng === undefined) {
        const dataMatch = html.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
        if (dataMatch) {
          extractedLat = Number(dataMatch[1]);
          extractedLng = Number(dataMatch[2]);
        }
      }
    }
  }

  return {
    finalUrl,
    title,
    description,
    extractedLat,
    extractedLng,
  };
}

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  const port = isProd ? Number(process.env.PORT || 3000) : 3000;

  app.get('/api/resolve-maps-link', async (req, res) => {
    const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!raw || raw.length > 1000) {
      res.status(400).json({ ok: false, error: 'Missing or invalid url parameter.' });
      return;
    }

    const normalized = raw.startsWith('http://') || raw.startsWith('https://')
      ? raw
      : `https://${raw}`;

    try {
      const resolved = await resolveGoogleMapsLink(normalized);
      res.json({ ok: true, ...resolved });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to expand Google Maps link.';
      res.status(400).json({ ok: false, error: message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`GetMyDoctor server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
