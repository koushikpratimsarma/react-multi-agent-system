import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'DEV_')
  const target = process.env.DEV_API_TARGET || env.DEV_API_TARGET || 'http://127.0.0.1:8080'

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '^/(api|chat|conversations|deep-research)(/|$)': { target },
        '^/(health|docs|openapi\\.json)(/|$)': { target },
      },
    },
  }
})
