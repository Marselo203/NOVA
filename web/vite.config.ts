import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// En desarrollo, /api va al backend (sin CORS). En producción se usa VITE_API_URL.
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: Object.fromEntries(['/api', '/media'].map((r) => [r, process.env.API_URL ?? 'http://localhost:8001'])),
  },
})
