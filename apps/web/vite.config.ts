import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwind from '@tailwindcss/vite';
import { demo } from './src/demo';
export default defineConfig({
  // Evaluate the three public fixtures once at build time. Keep the server
  // validators and their code-generation probes out of the browser.
  define: { __PUBLIC_INCIDENTS__: JSON.stringify(demo) },
  plugins: [vue(), tailwind()],
  server: { proxy: { '/api': process.env.API_ORIGIN || 'http://127.0.0.1:3000' } },
});
