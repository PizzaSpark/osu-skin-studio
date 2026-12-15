import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Lets local test scripts read skins from the osu! export folder during development.
    fs: { allow: ['.', ...(process.env.SKIN_TEST_DIR ? [process.env.SKIN_TEST_DIR] : [])] },
  },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
})
