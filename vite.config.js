import { defineConfig } from 'vite';

// Relative paths, so the built site works from any folder (GitHub Pages, a sub-path, or a file server).
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1200, assetsInlineLimit: 0 },
});
