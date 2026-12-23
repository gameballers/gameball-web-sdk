import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Serves the shared, gitignored examples/config.local.js at /config.local.js in both `vite` and
 * `vite preview`, so the alpha key never enters the bundle and the React sample shares the same
 * config as the vanilla one.
 */
function sharedConfig(): Plugin {
  const file = resolve(__dirname, '../config.local.js');
  const handler = (req: { url?: string }, res: { setHeader(k: string, v: string): void; end(body: string): void; statusCode: number }, next: () => void) => {
    if (req.url?.split('?')[0] !== '/config.local.js') { next(); return; }
    try {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(readFileSync(file, 'utf8'));
    } catch {
      res.statusCode = 404;
      res.end('// examples/config.local.js is missing — copy examples/config.example.js');
    }
  };
  return {
    name: 'gameball-shared-config',
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}

export default defineConfig({
  plugins: [react(), sharedConfig()],
});
