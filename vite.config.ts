import { staticLibRawBindings } from './build-libraw.ts'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { readFileSync } from 'node:fs'

export default defineConfig({
  base: './',
  optimizeDeps: { exclude: ['libraw-wasm-nothread'] },
  plugins: [
    react(),
    staticLibRawBindings(),
    viteSingleFile(),
    {
      name: 'framecue-notices',
      apply: 'build',
      transformIndexHtml(html) {
        const notices = readFileSync('docs/THIRD_PARTY_NOTICES.txt', 'utf8').replaceAll('-->', '-- >')
        return html + '\n<!--\n' + notices + '\n-->'
      },
    },
  ],
  server: { host: '127.0.0.1', port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  worker: { format: 'iife', plugins: () => [staticLibRawBindings()] },
  build: { target: ['es2022', 'safari16.4'], sourcemap: false },
})
