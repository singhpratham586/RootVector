import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwind from '@tailwindcss/vite';
export default defineConfig({
  plugins: [vue(), tailwind()],
  server: { proxy: { '/api': process.env.API_ORIGIN || 'http://127.0.0.1:3000' } },
});
