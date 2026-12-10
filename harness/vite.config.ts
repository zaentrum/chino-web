import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import { fileURLToPath } from 'node:url';
import tailwind from '../tailwind.config';
import { recordedPortal } from './recorded-portal.mjs';
import { standinCatalog } from './standin-catalog.mjs';

// The harness: the templates of addons in a real browser, with the app's own
// components and styles, against portal-api's recorded answers - or, with
// PORTAL=http://localhost:8080, against a running portal-api (README.md).
// The app's own pages that place them read a stand-in catalog
// (standin-catalog.mjs). HARNESS_PORT moves the page off its port.
const here = fileURLToPath(new URL('.', import.meta.url));
const portal = process.env.PORTAL;

export default defineConfig({
  root: here,
  plugins: [react(), recordedPortal({ live: !!portal }), standinCatalog({ portal: portal?.replace(/\/+$/, '') })],
  resolve: { alias: { 'react-oidc-context': `${here}oidc-stub.tsx` } },
  css: {
    postcss: {
      plugins: [tailwindcss({ ...tailwind, content: [`${here}*.{html,tsx}`, `${here}../src/**/*.{ts,tsx}`] }), autoprefixer()],
    },
  },
  server: {
    port: Number(process.env.HARNESS_PORT) || 5180,
    strictPort: true,
    proxy: portal ? { '/api/portal': { target: portal, changeOrigin: true } } : undefined,
  },
});
