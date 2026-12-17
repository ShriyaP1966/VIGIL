import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true
      }
    }
  },
  test: {
    environment: 'node',
    globals: true,
    // The contrast test reads src/index.css as raw text; Vitest blanks CSS unless it is included here.
    css: { include: [/index\.css/] }
  }
});
