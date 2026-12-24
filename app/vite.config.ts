import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'

// base './': dasselbe Build läuft in der Tauri-Hülle, als Artefakt-Vorschau und auf Cloudflare.
export default defineConfig({
  base: './',
  plugins: [svelte()],
  worker: { format: 'es' },
  build: { target: ['es2022', 'safari16.4', 'chrome111'], chunkSizeWarningLimit: 900 },
  server: { port: 5173, strictPort: true },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
})
