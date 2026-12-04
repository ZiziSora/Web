import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const port = Number(process.env.PORT || loadEnv(mode, process.cwd(), '').PORT || 3012);
  const target = `http://127.0.0.1:${port}`;
  const proxy = { '/api': { target }, '/ws': { target, ws: true } };
  return { plugins: [react()], build: { outDir: 'dist/web' }, server: { proxy }, preview: { proxy } };
});
