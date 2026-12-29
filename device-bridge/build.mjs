import { build } from 'esbuild';

// One file, plus koffi beside it: the part that talks to Windows’ own card reader service.
await build({ entryPoints: ['src/main.ts'], outfile: 'dist/device-bridge.cjs', bundle: true, platform: 'node', target: 'node22', format: 'cjs', sourcemap: true, legalComments: 'none', define: { 'import.meta.url': 'undefined' }, external: ['koffi', 'bufferutil', 'utf-8-validate'] });
