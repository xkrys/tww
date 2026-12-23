# [TWW] The Wicked Wounded Alliance Hub

A React and TypeScript single-page dashboard built with Vite. It keeps the futuristic, responsive alliance UI and Bear Trap calculator while providing private Supabase-backed roster, hive, schedule, and records panels.

The app starts at a mandatory sign-in gate and only opens after Supabase confirms an authorized alliance role. Row-level security protects private queries independently of the UI.

## Current setup status

The Supabase project configured in the local `.env.local` is the first project created for live use and must be treated as production. The access migration and `sync-sources` Edge Function have not been verified against its schema or data. The `alliance_role` RPC was previously missing from the API schema cache, and the `sync-sources` endpoint returned 404. No database changes have been made. No real roster, hive, schedule, or records are included in this public repository.

Do not apply the migration, deploy the Edge Function, change Auth/CORS settings, or seed data until a Supabase administrator inspects the live project's existing schema, data, migration history, backups, and RLS policies and approves the exact change. Passing local policy tests does not validate production security.

## Local development and checks

```sh
npm ci
npm run dev
npm test
npm run build
```

Vite serves the app locally at its development URL. The production build is written to `dist/` with the `/tww/` asset base used by `https://xkrys.github.io/tww/`. `VITE_BASE_PATH` can override the asset base; use `/` for a separate preview host.

The existing production Pages site is served from the `sd62829-stla-alliance-website` branch root. GitHub Pages provides one site for this repository, so switching its source or deploying a Vite Pages workflow would replace the existing site. Keep production Pages unchanged and use a separate static-host project or a separate Pages repository/site for a preview. The new `dev` branch does not itself create a separate deployment.

### Separate-host preview

Build and test the frontend for a separate-origin preview with:

```sh
npm ci
npm test
VITE_BASE_PATH=/ npm run build
```

The configured Supabase project is live production, not staging. Do not publish a preview that connects to it until an administrator verifies production access policies and approves the test scope. After approval, set only the public `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` build variables on the separate host and add its URL to the Supabase Auth redirect allowlist and Discord OAuth callback configuration. No separate hosting provider or deployment credentials are configured in this repository, so this setup does not deploy or alter the production Pages site.

The sync function's CORS allowlist supports Vite at `http://localhost:5173` or `http://127.0.0.1:5173` and local preview on port `8000`. Its preflight permits the `x-client-info` header sent by Supabase JS.

`.env.local` may provide `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; Vite embeds these public values in the browser bundle. The currently identified `.env.local` points to live production, so any local or hosted build using it is a production client and must not be used for writes before an administrator verifies access controls. The file is ignored by Git. `public/config.js` remains available for static hosting. The browser key must be protected by tested row-level security. Never put a service-role key, provider API key, password, or private alliance data in the client or this repository.

## Supabase setup

1. Treat the project configured in `.env.local` as production. Before connecting a preview or changing OAuth settings, have an administrator verify its access policies and approve the allowed test scope. Preserve the existing production redirect configuration unless a specific change is approved.
2. Enable anonymous sign-in for members using the shared-password gate. Council/admin accounts must sign in with Discord and receive roles through the private `alliance_private.roles` table. Never grant a role based on a selected player name.
3. Configure `public/config.js` with the project URL and public publishable/anon key. These values are visible to site visitors; row-level security is mandatory.
4. Link the Supabase CLI to the verified production project only after admin access is available. Inspect migration history and review the remote schema/data/RLS and backup before applying anything:

   ```sh
   supabase link --project-ref <project-ref>
   supabase migration list --linked
   supabase db push --dry-run
   # Apply only after an administrator confirms the target and pending migration.
   supabase db push
   ```

5. Add the provider and service-role values using Supabase Edge Function secrets; do not commit them:

   ```sh
   supabase secrets set \
     MIGHTPULSE_API_KEY=... \
     MIGHTPULSE_KINGDOM_ID=... \
     MIGHTPULSE_ALLIANCE_TAG=... \
     JEABSLIST_API_KEY=... \
     JEABSLIST_KINGDOM_ID=... \
     JEABSLIST_ALLIANCE_ID=... \
     JEABSLIST_MAP_X=... \
     JEABSLIST_MAP_Y=... \
     JEABSLIST_MAP_RADIUS=... \
     SUPABASE_SERVICE_ROLE_KEY=...
   supabase functions deploy sync-sources
   ```

   Supabase supplies `SUPABASE_URL` and `SUPABASE_ANON_KEY` to Edge Functions. The sync function verifies the caller's Discord-backed council/admin role before using its server-side service-role key.
6. Bootstrap the first admin only after verifying the Discord-linked Supabase Auth user ID in the provider dashboard. Insert that ID as `admin` into `alliance_private.roles` using the privileged SQL editor.
7. Link a verified Supabase Auth user to their provider roster ID in `public.alliance_player_links`. Council/admin roles can manage links; confirm identity before creating a link. The profile page shows an empty state until a link exists.
8. Test Discord sign-in, member unlock, unauthorized access, profile linking, and provider sync against production only after an administrator approves the plan and verifies security. Configure rate limiting/CAPTCHA for the shared-password flow before exposing it.

## Data behavior

- **Roster and hive map:** A council/admin member can invoke `sync-sources`. It merges MightPulse and Jeabslist member data by provider ID and stores normalized map coordinates. Provider adapters are server-side; API keys never reach the browser.
- **Member profile:** The authenticated user's roster entry is selected through `alliance_player_links`; users cannot create or change their own link.
- **Schedule/events:** Stored in `public.alliance_events`; council/admin accounts can manage records through an authorized database client.
- **Hive assignments and Bear Trap records:** Tables and private reads are ready, but initial data and management workflows are not supplied. These panels intentionally show empty states until the alliance provides data.
- The sync function upserts source results and records their sync time. It does not delete old rows when providers omit a member.

Local tests use PGlite to simulate authorization policies and mock provider APIs. Passing them does not replace testing against the target Supabase project, its API gateway, Discord OAuth, or deployed Edge Functions.
