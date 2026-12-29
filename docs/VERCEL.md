# Put the cloud on Vercel

Everything goes into one Vercel project, described by `vercel.json`:

| Part | What it is |
|---|---|
| `web` | The screens |
| `api` | The backend, from `backend/Dockerfile`. Vercel starts more copies when it is busy |
| `jobs` | One more copy of the backend that never stops, for reminders and regular payments |

The database is on Neon, files are in S3, and Redis is from Upstash.

> **Not proven yet.** `vercel.json` passes Vercel's published format check, and two copies of the backend have been tested together, but nothing has been deployed and the Docker image has never been built. Containers, services and daemons are all still in beta at Vercel. Do a trial run first, and use the list at the end.
>
> If it doesn't work out, [a server of your own](DEPLOYMENT.md) runs the same code.

## 1. Create the services
Choose Frankfurt everywhere, so that nothing has to travel far. To use another region, also change `fra1` in `vercel.json`.

- **Neon.** Create a database and copy its address with **connection pooling turned off**. Copies of the backend talk to each other through the database, which a pooled address doesn't allow. The log says so if the wrong one is used. The database is asked something every few seconds, so it never sleeps and will probably outgrow the free plan.
- **S3.** Create a bucket, keep it private, and make a key with only these permissions. `ListBucket` is what lets the backend tell a missing file from a refused one.
  ```json
  {
    "Version": "2012-10-17",
    "Statement": [
      { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "Resource": "arn:aws:s3:::YOUR-BUCKET/*" },
      { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::YOUR-BUCKET" }
    ]
  }
  ```
- **Redis.** Add Upstash from Vercel's Marketplace. Background work asks it for something to do all the time, so choose a fixed price and not one per command. Eviction must be off.
- **Vercel.** Use Pro. On the free plan `jobs` uses up its monthly allowance in about nine days.

## 2. Prepare the database
In one PowerShell window, from `kore-enterprise`:

```powershell
cd backend
```
```powershell
$env:DATABASE_URL = Read-Host "Paste the Neon address"
```
```powershell
pnpm db:deploy
```

Keep the window open for step 4. Never run `db:seed` here: it adds the example data.

## 3. Deploy
1. Merge the code into `main`, the branch Vercel puts live.
2. In Vercel, import the repository and leave the root directory as it is.
3. Add these settings before pressing **Deploy**:

| Setting | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `4100` |
| `WEB_URL` | The full address people will use, starting with `https://` |
| `DATABASE_URL` | The Neon address |
| `REDIS_URL` | The Upstash address, starting with `rediss://` |
| `ENCRYPTION_KEY` | 32 random bytes. The command below makes one |
| `S3_BUCKET`, `S3_REGION` | The bucket's name, and `eu-central-1` for Frankfurt |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | The S3 key |

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Keep the encryption key in a password manager. Without it, everyone has to set up two-step sign-in again.

4. After the first deployment, limit every setting to **Production**. Otherwise test versions would use the real data.
5. Set the function region to Frankfurt, and deploy again. If the address isn't the one in `WEB_URL`, correct that first: changes sent from any other address are refused.

## 4. Create the first administrator
In the window from step 2:

```powershell
$env:WEB_URL = "https://your-site-address"
```
```powershell
node dist/setup.js --organisation "Your company" --email you@company.com --first-name Ada --last-name Obi
```

It prints a link, valid for 24 hours, to choose a password. If `dist` is missing, run `pnpm packages` in `kore-enterprise` and then `pnpm build` in `backend`. Close the window afterwards, so that your own copy doesn't use the live database.

## 5. Check it
- `https://your-site-address/api/v1/health` answers, and you can sign in.
- The activity log shows your own internet address for that sign-in. If it shows another one, sign-in limits would count everybody as one person.
- Upload a document of about 15 MB, open it and download it again. Files over 4 MB are sent in parts, because Vercel refuses larger requests.
- Under **Daemons**, `jobs` is running.
- Connect an office, using your site address as its cloud address. Leave it for 20 minutes: Vercel ends each connection after a while, and the office should come back by itself within seconds.
- Use **Start scan** a few times, from two computers.
- The logs don't say that copies can't hear each other.

## Updates
When a change adds to `backend/prisma/migrations`, do step 2 before merging into `main`. Vercel doesn't update the database itself.
