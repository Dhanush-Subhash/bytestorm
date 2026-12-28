# ByteStorm shared Supabase setup

## Supabase tables

Run `supabase/schema.sql` in the Supabase SQL Editor once. Then run `supabase/event_timeline.sql` in a new query to create and seed the editable event timeline. Both scripts grant the backend `service_role` the table privileges it needs while leaving browser roles revoked. Run `supabase/domains_2027.sql` to clear the two retired AI domains from existing team rows.

For an existing database, also run `supabase/participation_status_2027.sql` to add zonal-round selection status fields and grant the Vercel backend the required team update/removal privileges.

Run `supabase/competition_map_2027.sql` to enable the shared race timer and stage completion times for the admin map.

The admin Colosseum map is drawn in the browser and does not need a 3D library. Drag to orbit, pinch or use the mouse wheel to zoom, and use **Reset camera** to return to the overview. If the timer says `RUN SQL SETUP TO ENABLE TIMER`, run the migration above and redeploy the Vercel project.

## Vercel settings

In your Vercel project, open **Settings → Environment Variables** and add these for Production:

| Key | Value |
| --- | --- |
| `SUPABASE_URL` | `https://avvetvwleuomfgxdgckn.supabase.co` |
| `SUPABASE_SECRET_KEY` | A newly created Supabase secret key. Never put this in source code or chat. |
| `APP_SESSION_SECRET` | A random value generated with `openssl rand -base64 48` |
| `ADMIN_USERNAME` | `holaAmigo` |
| `ADMIN_PASSWORD` | `duster6606` |

The admin values are checked by `api/index.mjs`; they are not included in the HTML. Redeploy after adding or changing environment variables.

## Deploy

Deploy this directory (`bytestorm/bytestorm`) as the Vercel project root. The Vercel function in `api/index.mjs` handles team registration, sign-in, joining, progress updates, the public roster view, and admin timeline edits. Browser storage is used only for signed session tokens and theme preference.
