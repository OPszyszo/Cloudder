import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

function statusRoute(server) {
  server.middlewares.use((req, _, next) => {
    if (req.url.split('?')[0].replace(/\/$/, '') === '/status') req.url = '/status.html'
    next()
  })
}
export default defineConfig({
  plugins: [
    react(),
    { name: 'standalone-status', configureServer: statusRoute, configurePreviewServer: statusRoute },
  ],
  build: {
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'supabase', test: /@supabase/ }] } },
      input: { main: resolve('index.html'), status: resolve('status.html') },
    },
  },
})
