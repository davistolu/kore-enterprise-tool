import { Agent } from 'node:http';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const api = process.env.API_URL ?? 'http://localhost:4100';

/** Kept open between requests. Node on Windows can stall on large answers when each connection is closed straight after. */
const agent = new Agent({ keepAlive: true });

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@kore/ui': path.resolve(import.meta.dirname, '../packages/ui/src'),
      '@kore/contracts': path.resolve(import.meta.dirname, '../packages/contracts/src/index.ts'),
    },
    // One copy of each, even though the shared components sit in another folder.
    dedupe: ['react', 'react-dom', 'react-router', '@tanstack/react-query', 'react-hook-form', 'zod', 'radix-ui', 'sonner', 'zustand'],
  },
  server: {
    port: 4200,
    fs: { allow: ['..'] },
    strictPort: true,
    // Same origin in development as in production, so the sign-in cookie behaves the same way.
    proxy: { '/api': { target: api, agent }, '/ws': { target: api, ws: true } },
  },
  build: { rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom', 'react-router'], ui: ['radix-ui', 'cmdk', 'lucide-react'] } } } },
  test: { environment: 'jsdom', setupFiles: ['src/test/setup.ts'], include: ['src/**/*.test.{ts,tsx}'] },
});
