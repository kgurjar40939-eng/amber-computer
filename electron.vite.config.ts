import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

const shared = { '@shared': resolve('src/shared') }

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: shared },
    build: {
      rollupOptions: {
        // The voice worker runs in its own utility process, so it is a separate entry.
        input: { index: resolve('src/main/index.ts'), voiceWorker: resolve('src/main/voice/worker.ts') },
      },
    },
  },
  preload: { plugins: [externalizeDepsPlugin()], resolve: { alias: shared } },
  renderer: {
    plugins: [react()],
    resolve: { alias: { ...shared, '@brand': resolve('brand') } },
    // Fonts (the maths fonts) stay separate files: the window only loads fonts from the app itself,
    // never from inline data, so small ones must not be inlined.
    build: { assetsInlineLimit: (file: string) => (/\.(woff2?|ttf|otf)$/i.test(file) ? false : undefined) },
  },
})
