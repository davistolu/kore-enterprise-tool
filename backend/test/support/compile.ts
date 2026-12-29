import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { transform } from '@swc/core';

/** As deep as src and dist, so paths from the code to backend/assets still fit. */
export const OUT = path.resolve('.test-build');

/**
 * Compiles src once with SWC. API tests load the result as ordinary Node modules, which starts about ten
 * times faster than passing every file through Vitest. Types are checked separately by `pnpm typecheck`.
 */
export async function compile() {
  await rm(OUT, { recursive: true, force: true });
  const files = (await readdir('src', { recursive: true })).filter((f) => f.endsWith('.ts'));
  await Promise.all(
    files.map(async (f) => {
      const filename = path.resolve('src', f);
      const { code } = await transform(await readFile(filename, 'utf8'), {
        filename, swcrc: false, sourceMaps: 'inline', module: { type: 'commonjs', ignoreDynamic: true },
        jsc: { target: 'es2023', parser: { syntax: 'typescript', decorators: true }, transform: { legacyDecorator: true, decoratorMetadata: true, useDefineForClassFields: false } },
      });
      const target = path.join(OUT, f.replace(/\.ts$/, '.js'));
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, code);
    }),
  );
}
