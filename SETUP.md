# ByteStorm shared database setup

## 1. Create the database tables

In Supabase, open **SQL Editor → New query**, paste all of `supabase/schema.sql`, and run it. The tables start with Row Level Security enabled and no browser-role grants. The Vercel function uses the secret key only on the server.

## 2. Add Vercel environment variables

In Vercel, open this project's **Settings → Environment Variables → Add New**. Add these variables for **Production** (and Preview too if you plan to test previews):

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | `https://avvetvwleuomfgxdgckn.supabase.co` |
| `SUPABASE_SECRET_KEY` | Create/copy a secret key from Supabase **Settings → API Keys**. Never put this in a source file or send it in chat. |
| `APP_SESSION_SECRET` | A long random value, for example the output of `openssl rand -base64 48` |
| `ADMIN_USERNAME` | `admin` |
| `ADMIN_PASSWORD` | `admin7766` (replace with a stronger password before using this on a public site) |

Save the variables and trigger a new deploy so the function receives them. The publishable key is not needed by this server-function design.

## 3. Deploy and use the site

Deploy the contents of this project directory (`bytestorm/bytestorm`) with Vercel. The `api/index.mjs` file is the server function used by the website. For local development, use the Vercel CLI and run `vercel dev`; place local-only values in an ignored `.env` file using the same names above.

After deployment, open the site and create a team. Open the same site in another browser/device and join with its code. Open **Admin access** and sign in with the environment credentials to see shared teams and save problem statements.

Existing teams in browser `localStorage` do not move automatically. Re-create them through the site or request a one-time import if you need to preserve those prototype records.
