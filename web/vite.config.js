import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import slimBuild from './scripts/slim-build.mjs'

// Python sunucusu (8000) bu sunucunun arkasinda calisir: arayuz ayni adresten ulasir.
// Boylece site bir tunel linkiyle baska bir bilgisayardan da acilabilir.
const API = 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [react(), slimBuild()],
  server: {
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/ws': { target: 'ws://127.0.0.1:8000', ws: true },
      '/tts': API,
      '/health': API,
      '/live-signs': API,
      '/predict': API,
    },
  },
})
