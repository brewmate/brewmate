import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const webRoot = resolve(import.meta.dirname, '../web')

export default defineConfig({
  main: {
    build: { rollupOptions: { input: resolve(import.meta.dirname, 'src/main.ts') } }
  },
  preload: {
    build: {
      // Um preload em sandbox precisa ser CommonJS.
      rollupOptions: {
        input: resolve(import.meta.dirname, 'src/preload.ts'),
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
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
