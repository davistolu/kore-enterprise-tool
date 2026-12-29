import path from 'node:path';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

const built = path.resolve('.local/test-build').replaceAll('\\', '/');

export default defineConfig({
  test: {
    pool: 'forks',
    // Must match WORKERS in test/support/databases.ts.
    poolOptions: { forks: { maxForks: 4, minForks: 1 } },
    projects: [
      {
        plugins: [swc.vite({ module: { type: 'es6' }, jsc: { parser: { syntax: 'typescript', decorators: true }, transform: { legacyDecorator: true, decoratorMetadata: true }, target: 'es2022' } })],
        test: { name: 'unit', include: ['test/unit/**/*.test.ts'], environment: 'node' },
      },
      {
        // API tests use the copy of src that test/support/compile.ts makes, loaded by Node itself.
        resolve: { alias: [{ find: /^.*\/src\/(.*)$/, replacement: `${built}/$1.js` }] },
        test: {
          name: 'api', include: ['test/api/**/*.test.ts'], environment: 'node', globalSetup: ['test/support/global-setup.ts'], setupFiles: ['test/support/env.ts'],
          server: { deps: { external: [/test-build/] } },
          // Files in one worker share loaded modules. Each still starts its own app and organisation.
          isolate: false, testTimeout: 20_000, hookTimeout: 40_000,
        },
      },
    ],
  },
});
