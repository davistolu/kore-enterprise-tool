# Put the cloud on Vercel

There are two Vercel projects from the same repository:

| Project | Root Directory | Preset | Settings file |
|---|---|---|---|
| Website | `frontend` | Vite | `frontend/vercel.mjs` |
| Backend | `backend` | NestJS | `backend/vercel.json` |

People only use the website's address. It passes everything under `/api` on to the backend. The database is on Neon and files are in S3. Redis isn't needed.

It is set up to fit the free plan:
- **Reminders and regular payments** run when someone uses the app, and once a day at about 6 in the morning, Lagos time, if nobody does. Nothing is lost while the backend sleeps, but some reminders arrive later.
- **Notifications** are checked for each minute, because an open live connection would use up the free allowance.

> **Not proven yet.** The backend builds with Vercel's own tool, but it has never been deployed. Do a trial run first, and use the list at the end.
>
> If it doesn't work out, [a server of your own](DEPLOYMENT.md) runs the same code.

## 1. Create the services
Choose Frankfurt everywhere, so that nothing has to travel far.

- **Neon.** Create a database and copy its address with **connection pooling turned off**. Copies of the backend talk to each other through the database, which a pooled address doesn't allow. The log says so if the wrong one is used.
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
- **Vercel.** The free plan gives the backend about 180 awake hours a month. If they run out, Vercel can stop the app for 30 days, or until you ask its support. Look at **Usage** each week.

> **Don't leave an office server connected on the free plan.** Its connection keeps the backend awake day and night, which uses up the month in about a week. Vercel also keeps the free plan for personal, non-commercial use.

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

Keep the window open for step 5. Never run `db:seed` here: it adds the example data.

## 3. Deploy the backend
1. Merge the code into `main`, the branch Vercel puts live.
2. Import the repository. Set **Root Directory** to `backend` and choose the **NestJS** preset. Leave **Include files outside the root directory** on, because the build also uses `pnpm-lock.yaml` and the shared packages. No Docker is involved.
3. Add these settings, for **Production** only, so that test versions can't reach the real data:

| Setting | Value |
|---|---|
| `WEB_URL` | The **website's** address, starting with `https://`. Changes sent from any other address are refused |
| `DATABASE_URL` | The Neon address |
| `ENCRYPTION_KEY` | 32 random bytes. The command below makes one |
| `S3_BUCKET`, `S3_REGION` | The bucket's name, and `eu-central-1` for Frankfurt |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | The S3 key |

**Keeping files with Neon instead of Amazon.** In the Neon project, open **Object storage** and create a **Private** bucket. Then open **Connect**, **Storage**, **Parameters only**, and copy the values across under our names. Neon's own names don't work here.

| Our setting | Neon's value |
|---|---|
| `S3_BUCKET` | The name you gave the bucket. Neon doesn't list it with the others |
| `S3_ENDPOINT` | `AWS_ENDPOINT_URL_S3` |
| `S3_REGION` | `AWS_REGION` |
| `S3_ACCESS_KEY_ID` | `AWS_ACCESS_KEY_ID` |
| `S3_SECRET_ACCESS_KEY` | `AWS_SECRET_ACCESS_KEY` |

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Keep the encryption key in a password manager. Without it, everyone has to set up two-step sign-in again.

4. Deploy. The backend runs in Frankfurt, next to the database, because `vercel.json` says so. `https://your-backend-address/api/v1/health` should answer `{"status":"ok"}`. If the database can't be used, the same page says why. `/api/v1/health/files` does the same for S3, by saving and removing a tiny file.

## 4. Connect the website
1. In the website's project, add the setting `API_URL` with the backend's address, such as `https://kore-backend.vercel.app`.
2. Deploy the website again. The setting is only read during a build.

## 5. Create the first administrator
In the window from step 2:

```powershell
$env:WEB_URL = "https://your-website-address"
```
```powershell
node dist/setup.js --organisation "Your company" --email you@company.com --first-name Ada --last-name Obi
```

It prints a link, valid for 24 hours, to choose a password. If `dist` is missing, run `pnpm packages` in `kore-enterprise` and then `pnpm build` in `backend`. Close the window afterwards, so that your own copy doesn't use the live database.

## 6. Check it
- `https://your-website-address/api/v1/health` answers, and you can sign in.
- The activity log shows your own internet address for that sign-in. If it shows another one, Vercel is hiding it behind the website's. Everything still works, but the log is less useful.
- Upload a document of about 15 MB, open it and download it again. Files over 4 MB are sent in parts, because Vercel refuses larger requests.
- In the backend's project, under **Cron Jobs**, `/api/v1/health/wake` is listed.
- On a paid plan, connect an office, using the **backend's** address as its cloud address. Leave it for 20 minutes: Vercel ends each connection after a while, and the office should come back by itself within seconds.
- Use **Start scan** a few times, from two computers.
- The logs don't say that copies can't hear each other.

## Updates
When a change adds to `backend/prisma/migrations`, do step 2 before merging into `main`. Vercel doesn't update the database itself.
