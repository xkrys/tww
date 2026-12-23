# [TWW] The Wicked Wounded Alliance Hub

A React and TypeScript single-page dashboard built with Vite. It keeps the futuristic, responsive alliance UI and Bear Trap calculator while providing private Supabase-backed roster, hive, schedule, and records panels.

The app starts at a mandatory sign-in gate and only opens after Supabase confirms an authorized alliance role. Row-level security protects private queries independently of the UI.

## Current setup status

The staging Supabase project and Discord OAuth provider are configured for local development, but the access migration and `sync-sources` Edge Function have not been deployed there. Verify the staging schema, existing data, migration history, and RLS policies with an administrator before making database changes. No real roster, hive, schedule, or records are included in this public repository.

The schema in `supabase/migrations/202612230001_access.sql` and the `sync-sources` Edge Function have not been tested against a provisioned Supabase project. Do not apply the migration or deploy private data until staging authentication, access policies, and provider sync have been verified.

## Local development and checks

```sh
npm ci
npm run dev
npm test
npm run build
```

Vite serves the app locally at its development URL. The production build is written to `dist/` with the `/tww/` asset base used by `https://xkrys.github.io/tww/`. `VITE_BASE_PATH` can override the asset base; use `/` for a separate staging host.

The existing production Pages site is served from the `sd62829-stla-alliance-website` branch root. GitHub Pages provides one site for this repository, so switching its source or deploying a Vite Pages workflow would replace the existing site. Keep production Pages unchanged and use a separate static-host project or a separate Pages repository/site for staging. The new `dev` branch does not itself create a separate deployment.

### Staging preview hosting

Build and test the frontend for a separate-origin preview with:

```sh
npm ci
npm test
VITE_BASE_PATH=/ npm run build
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as public build-time variables on that staging host. Add the preview URL to the staging Supabase Auth redirect allowlist and the Discord OAuth callback configuration. Do not publish until staging access policies are verified. No separate hosting provider or deployment credentials are configured in this repository, so this setup does not deploy or alter the production Pages site.

The sync function's CORS allowlist supports Vite at `http://localhost:5173` or `http://127.0.0.1:5173` and local preview on port `8000`. Its preflight permits the `x-client-info` header sent by Supabase JS.

For local testing, `.env.local` may provide `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; Vite embeds these public values in the browser bundle. The file is ignored by Git. `public/config.js` remains available for static hosting. The browser key must be protected by tested row-level security. Never put a service-role key, provider API key, password, or private alliance data in the client or this repository.

## Supabase setup

1. Configure the staging Supabase project and Discord OAuth. Add the staging preview URL and local development URL to the provider and Supabase redirect allowlists; preserve the production redirect configuration.
2. Enable anonymous sign-in for members using the shared-password gate. Council/admin accounts must sign in with Discord and receive roles through the private `alliance_private.roles` table. Never grant a role based on a selected player name.
3. Configure `public/config.js` with the project URL and public publishable/anon key. These values are visible to site visitors; row-level security is mandatory.
4. Link the Supabase CLI to the verified staging project. Inspect migration history and review the remote schema/data/RLS before applying anything:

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
8. Test Discord sign-in, member unlock, unauthorized access, profile linking, and provider sync against staging. Configure rate limiting/CAPTCHA for the shared-password flow and complete a security review before production data is loaded.

## Data behavior

- **Roster and hive map:** A council/admin member can invoke `sync-sources`. It merges MightPulse and Jeabslist member data by provider ID and stores normalized map coordinates. Provider adapters are server-side; API keys never reach the browser.
- **Member profile:** The authenticated user's roster entry is selected through `alliance_player_links`; users cannot create or change their own link.
- **Schedule/events:** Stored in `public.alliance_events`; council/admin accounts can manage records through an authorized database client.
- **Hive assignments and Bear Trap records:** Tables and private reads are ready, but initial data and management workflows are not supplied. These panels intentionally show empty states until the alliance provides data.
- The sync function upserts source results and records their sync time. It does not delete old rows when providers omit a member.

Local tests use PGlite to simulate authorization policies and mock provider APIs. Passing them does not replace testing against the target Supabase project, its API gateway, Discord OAuth, or deployed Edge Functions.
