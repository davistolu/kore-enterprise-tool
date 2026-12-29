import { build } from 'esbuild';

// One file with everything in it, so an office computer needs Node and nothing else.
await build({ entryPoints: ['src/main.ts'], outfile: 'dist/office-server.cjs', bundle: true, platform: 'node', target: 'node22', format: 'cjs', sourcemap: true, legalComments: 'none', external: ['bufferutil', 'utf-8-validate'] });
