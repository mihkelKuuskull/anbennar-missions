import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// The frontend lives in web/ and is built into dist/, which Tauri embeds into the exe
// (see frontendDist in src-tauri/tauri.conf.json).
export default defineConfig({
  root: 'web',
  plugins: [svelte({ configFile: false })],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
});
