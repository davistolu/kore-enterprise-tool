import { Agent } from 'node:http';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.OFFICE_URL ?? 'http://localhost:4300';

/** Kept open between requests. Node on Windows can stall on large answers when each connection is closed straight after. */
const agent = new Agent({ keepAlive: true });

/** The office screens. Built into plain files that the office server hands out itself. */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@kore/ui': path.resolve(import.meta.dirname, '../packages/ui/src'),
      '@kore/contracts': path.resolve(import.meta.dirname, '../packages/contracts/src/index.ts'),
    },
    dedupe: ['react', 'react-dom', 'react-router', '@tanstack/react-query', 'react-hook-form', 'zod', 'radix-ui', 'sonner', 'zustand'],
  },
  server: { port: 4301, strictPort: true, fs: { allow: ['..'] }, proxy: { '/api': { target: api, agent }, '/ws': { target: api, ws: true } } },
});
