import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Cargo.toml is the one place the version is set
const version = /^version = "([^"]+)"/m.exec(readFileSync(new URL('../backend/Cargo.toml', import.meta.url), 'utf8'))![1]

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
  },
})
