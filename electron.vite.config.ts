import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const webRoot = resolve(import.meta.dirname, 'apps/web')

export default defineConfig({
  main: {},
  preload: {
    build: {
      // Um preload em sandbox precisa ser CommonJS.
      rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } }
    }
  },
  renderer: {
    plugins: [react()],
    root: webRoot,
    build: {
      outDir: resolve(import.meta.dirname, 'out/renderer'),
      rollupOptions: { input: resolve(webRoot, 'index.html') }
    }
  }
})
