import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import 'dotenv/config';
import { resolveGoogleMapsLink } from './maps-resolver.ts';
import { configureSeo, renderSeoPage, robotsTxt, sitemapXml } from './seo.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  configureSeo({
    siteUrl: process.env.SITE_URL,
    supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
    supabaseKey: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
  });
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

  app.get('/robots.txt', async (_req, res) => {
    res.type('text/plain').send(await robotsTxt());
  });
  app.get('/sitemap.xml', async (_req, res) => {
    res.type('application/xml').send(await sitemapXml());
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.get(/^\/(c\/[^/]+|clinics(\/in\/[^/]+)?)\/?$/, async (req, res, next) => {
      try {
        const template = await vite.transformIndexHtml(req.originalUrl, fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf-8'));
        const page = await renderSeoPage(req.path, template);
        if (!page) return next();
        res.status(page.status).type('html').send(page.html);
      } catch (e) {
        next(e);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', async (req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const template = fs.readFileSync(indexFile, 'utf-8');
        const page = await renderSeoPage(req.path, template).catch(() => null);
        if (page) res.status(page.status).type('html').send(page.html);
        else res.type('html').send(template);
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
