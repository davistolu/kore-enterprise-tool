// Where Vercel starts the backend. It picks the first file that loads @nestjs/core, looking in `src/main.ts` before this
// one, so `src/main.ts` mustn't. This runs what `pnpm build` made instead of having Vercel compile everything again.
process.env.NODE_ENV ??= 'production';
require('@nestjs/core');
require('./dist/main.js');
