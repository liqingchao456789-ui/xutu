import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1300, license: { fileName: 'third-party-licenses.txt' } },
  server: { proxy: { '/api': {target: 'http://127.0.0.1:43127', changeOrigin: true, configure(proxy){proxy.on('proxyReq',r=>r.setHeader('origin','http://127.0.0.1:43127'))}} } }
})
