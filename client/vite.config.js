import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    /*
     * The browser calls /api on this dev server and vite forwards it to the Express API, so
     * development needs no CORS setup and no second port in the UI. Set VITE_PROXY_TARGET when the
     * API runs somewhere else. In production VITE_API_URL holds the API origin instead, and the API's
     * CORS_ORIGIN must list this site's origin.
     */
    proxy: {
      '/api': {
        target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
})
