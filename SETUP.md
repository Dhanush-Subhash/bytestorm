# ByteStorm shared Supabase setup

## Supabase tables

Run `supabase/schema.sql` in the Supabase SQL Editor once. Then run `supabase/event_timeline.sql` in a new query to create and seed the editable event timeline. Both scripts grant the backend `service_role` the table privileges it needs while leaving browser roles revoked. Run `supabase/domains_2027.sql` to clear the two retired AI domains from existing team rows.

For an existing database, also run `supabase/participation_status_2027.sql` to add zonal-round selection status fields and grant the Vercel backend the required team update/removal privileges.

Run `supabase/competition_map_2027.sql` to enable the shared organiser stopwatch and stage completion times.

Run `supabase/team_stopwatch_awards_2027.sql` after that to add each team’s synced stopwatch, final awards, and published-results flag. The admin page lets you assign a winner and runner-up to Hardware and Software, then publish the four placements. Publishing pauses the shared stopwatch and triggers the login-page fireworks and Hall of Fame.

The login-page Colosseum shows live team progress bars. A team stopwatch follows the admin stopwatch, pauses at 100%, and resumes from the admin stopwatch value if progress is unchecked. For existing databases, run both migration files above in Supabase SQL Editor and redeploy the Vercel project.

The public Hall of Fame updates from saved winner and runner-up placements as soon as the login page refreshes its event data. Use **Publish winners & finish** to pause the competition and show the winner fireworks. **Restart competition** resets the shared timer, team progress and saved placements while keeping team rosters. Coordinator records are split into Hardware and Software, each with faculty and student groups. Existing coordinator tables should run `supabase/coordinator_domains_2027.sql` once; existing records are initially placed under Hardware and can be moved from the admin editor.

## Vercel settings

In your Vercel project, open **Settings → Environment Variables** and add these for Production:

| Key | Value |
| --- | --- |
| `SUPABASE_URL` | `https://avvetvwleuomfgxdgckn.supabase.co` |
| `SUPABASE_SECRET_KEY` | A newly created Supabase secret key. Never put this in source code or chat. |
| `APP_SESSION_SECRET` | A random value generated with `openssl rand -base64 48` |
| `ADMIN_USERNAME` | A username of your choice. Set it only in Vercel. |
| `ADMIN_PASSWORD` | A long, new password. Set it only in Vercel. |

The admin values are checked by `api/index.mjs`; they are not included in the HTML. Redeploy after adding or changing environment variables.

## Deploy

Deploy this directory (`bytestorm/bytestorm`) as the Vercel project root. The Vercel function in `api/index.mjs` handles team registration, sign-in, joining, progress updates, the public roster view, and admin timeline edits. Browser storage is used only for signed session tokens and theme preference.
