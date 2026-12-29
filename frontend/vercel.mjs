/**
 * Settings for the website's own project on Vercel. Requests to /api go on to the backend, which has a project of its
 * own, so the browser only ever talks to one address and the sign-in cookie works.
 */
const given = process.env.API_URL?.trim();
// Only the origin is kept, so an address copied with a path or a slash at the end works too.
const backend = given ? new URL(/^https?:\/\//.test(given) ? given : `https://${given}`).origin : null;
if (!backend) console.warn('API_URL is not set, so the website has no backend yet. Add it in the project settings and deploy again.');

const csp = "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const header = (key, value) => ({ key, value });

export const config = {
  framework: 'vite',
  // The build tools are needed even if NODE_ENV is set to production in the project.
  installCommand: 'pnpm install --frozen-lockfile --prod=false --filter frontend...',
  // An open live connection counts as use for as long as it lasts, so notifications are checked for each minute instead.
  buildCommand: 'VITE_LIVE_UPDATES=off pnpm build',
  outputDirectory: 'dist',
  rewrites: [
    ...(backend ? [{ source: '/api/:path*', destination: `${backend}/api/:path*` }] : []),
    { source: '/((?!assets/|api/).*)', destination: '/index.html' },
  ],
  headers: [
    {
      source: '/(.*)',
      headers: [
        header('Strict-Transport-Security', 'max-age=31536000'),
        header('X-Content-Type-Options', 'nosniff'),
        header('X-Frame-Options', 'DENY'),
        header('Referrer-Policy', 'same-origin'),
        header('Content-Security-Policy', csp),
      ],
    },
    { source: '/assets/(.*)', headers: [header('Cache-Control', 'public, max-age=31536000, immutable')] },
    // Answers belong to the person who asked, so Vercel must never keep one.
    { source: '/api/(.*)', headers: [header('CDN-Cache-Control', 'no-store')] },
  ],
};
