import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const proxy = { '/api': 'http://127.0.0.1:8000' }

// Visitors arriving through the Cloudflare link can view and search, but not change anything.
// You, on http://localhost:5173, keep full access.
function viewOnlyForVisitors() {
  const guard = (server) => {
    server.middlewares.use((req, res, next) => {
      const visitor = Boolean(req.headers['cf-connecting-ip'])
      const reading = req.method === 'GET' || req.method === 'HEAD'
      const searching = req.method === 'POST' && req.url === '/api/search/semantic'
      if (!visitor || reading || searching) return next()
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ detail: 'This shared link is view only.' }))
    })
  }
  return { name: 'view-only-for-visitors', configureServer: guard, configurePreviewServer: guard }
}

export default defineConfig({
  plugins: [viewOnlyForVisitors(), react(), tailwindcss()],
  server: { port: 5173, proxy },
  preview: { port: 5173, proxy },
})
