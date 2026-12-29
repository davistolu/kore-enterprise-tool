# Put the cloud on a server

> The Docker files were written on a computer without Docker. The packaging step inside them was tried by itself, and its result started in production mode with a fresh database, but the images have not been built or run yet. Try them on a test server first.

## What you need
- A Linux server with Docker, 2 processors and 4 GB of memory to start with
- A web address that points at it, with ports 80 and 443 open
- Optional: an email service (its SMTP address). Without one, nothing is emailed, and you copy and send people their links yourself

## First time
1. Copy `.env.example` to `.env` beside `docker-compose.yml` and fill it in. For `ENCRYPTION_KEY`, use the output of `openssl rand -base64 32`; for the database password, `openssl rand -hex 24`.
2. Start everything. The database is brought up to date first, and the HTTPS certificate is fetched automatically.
   ```
   docker compose up -d --build
   ```
3. Create the organisation and its first administrator. It prints a link, valid for 24 hours, to choose a password.
   ```
   docker compose exec api node dist/setup.js --organisation "Your company" --email you@company.com --first-name Ada --last-name Obi
   ```

Never run the example data (`db:seed`) on a real server.

## Updates
Back up first, then:
```
docker compose up -d --build
```
If the database step fails, the new version doesn't start. See `docker compose logs migrate`.

## Backups
Three things belong together. Keep copies away from the server.

| What | How |
|---|---|
| Database | `docker compose exec -T db pg_dump -U kore -Fc kore_enterprise > kore.dump` |
| Files (photos, cards) | the `files` volume, or your S3 bucket's own versioning |
| `.env` | in a password manager. Without `ENCRYPTION_KEY`, two-step sign-in has to be set up again by everyone |

To put a copy back:
```
docker compose stop api web
docker compose exec -T db pg_restore -U kore -d kore_enterprise --clean --if-exists < kore.dump
docker compose up -d
```
Offices keep their own records meanwhile. When they reconnect they notice that the cloud went back to an earlier copy, fetch everything again and send their last 90 days of attendance and door events again. The cloud keeps one copy of each. If an office was away for a long time, choose **Send everything again** on its page to be sure. Changes people made in the cloud after the copy was taken are gone, so check cancelled cards, access rules and any door that was set open or locked. Try a restore on a spare server every few months: a backup nobody has restored is only a hope.

## Files in S3 instead
Set the `S3_` values in `.env`. They take over from the folder. The bucket must be private.

## More than one API server
Keep files in S3, so that all of them share the files. Redis is optional: with `REDIS_URL` they also share the limits on how fast one address can send requests, and without it each keeps its own count. Background work and sign-in lockouts are shared through the database either way. They pass messages to each other through the database, which needs a direct address and not a pooled one. Tests cover two at once, but it hasn't been used on a real server.

For Vercel, see [Put the cloud on Vercel](VERCEL.md).

## Settings worth knowing
| Setting | Meaning |
|---|---|
| `WEB_URL` | The address people use. Must be https. Changes from any other site are refused |
| `ID_CHECK_URL` | Address in ID card QR codes, if different. Phones must be able to open it. Changing it doesn't change cards already printed |
| `SESSION_IDLE_MINUTES`, `SESSION_MAX_HOURS` | When people are signed out |

The API expects exactly one reverse proxy in front of it (Caddy, in these files). With another in front of that, visitors' addresses in the activity log and the sign-in limits would be wrong.
