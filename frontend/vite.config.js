import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Em desenvolvimento (npm run dev), /api e /data vao para o backend Node.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3000', '/data': 'http://localhost:3000' } },
  worker: { format: 'es' },
});
