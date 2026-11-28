import { defineConfig, loadEnv } from 'vite'
import type { PreviewServer, ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import { realtimeHandler, realtimeKey } from './server/realtime.mjs'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const key = realtimeKey(env)
  const registerRealtime = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use('/api/realtime', (req, res) => {
      void realtimeHandler(req, res, key)
    })
  }

  return {
    envPrefix: 'VITE_PUBLIC_',
    plugins: [react(), {
      name: 'live-voice',
      configureServer: registerRealtime,
      configurePreviewServer: registerRealtime,
    }],
  }
})
