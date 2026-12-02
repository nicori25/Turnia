import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { turniaPwa } from './scripts/pwa-plugin.js'

export default defineConfig({
  plugins: [vue(),turniaPwa()],
})
