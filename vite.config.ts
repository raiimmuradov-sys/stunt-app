import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

import fs from 'node:fs'
import path from 'node:path'

function stuntersApi(): Plugin {
  return {
    name: 'stunters-api',
    configureServer(server) {
      const dataDir = path.join(process.cwd(), 'data')
      const dbFile = path.join(dataDir, 'stunters.json')

      const readDb = () => {
        try {
          if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })
          if (!fs.existsSync(dbFile)) fs.writeFileSync(dbFile, '[]', 'utf8')
          const raw = fs.readFileSync(dbFile, 'utf8')
          const parsed = JSON.parse(raw)
          return Array.isArray(parsed) ? parsed : []
        } catch {
          return []
        }
      }

      const writeDb = (value: unknown) => {
        if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })
        fs.writeFileSync(dbFile, JSON.stringify(value, null, 2), 'utf8')
      }

      server.middlewares.use('/api/stunters', (req: any, res: any, next: any) => {
        if (!req.url) return next()

        if (req.method === 'GET') {
          const data = readDb()
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ stunters: data }))
          return
        }

        if (req.method === 'POST') {
          let body = ''
          req.on('data', (chunk: any) => {
            body += chunk
          })
          req.on('end', () => {
            try {
              const parsed = JSON.parse(body || '{}')
              const stunters = (parsed as any)?.stunters
              if (!Array.isArray(stunters)) {
                res.statusCode = 400
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify({ error: 'Invalid payload' }))
                return
              }

              writeDb(stunters)
              res.statusCode = 200
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ ok: true }))
            } catch {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: 'Invalid JSON' }))
            }
          })
          return
        }

        return next()
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), stuntersApi()],
})
