# [TWW] The Wicked Wounded Alliance Hub

A React and TypeScript single-page dashboard built with Vite. It keeps the futuristic, responsive alliance UI and Bear Trap calculator while providing private Supabase-backed roster, hive, schedule, and records panels.

The app starts at a mandatory sign-in gate and only opens after Supabase confirms an authorized alliance role. Row-level security protects private queries independently of the UI.

## Current setup status

The configured Supabase project is live production. The initial access migration (`202612230001_access.sql`) and Discord-only forward migration (`202612230002_require_discord_provider.sql`) are applied. The forward migration preserves app data, role assignments, and legacy private-table rows while removing shared-password RPCs and requiring a Discord provider claim plus an assigned role. The existing admin role is intact; preflight confirmed there were no app rows or legacy password/grant rows. All seven public app tables have RLS enabled. Both sync Edge Functions and the twice-daily UTC job are configured.

Do not reapply or edit the initial migration; use a new versioned migration for future schema changes. The Supabase Security Advisor flags authenticated `SECURITY DEFINER` RPCs and policies available to authenticated sessions. Database role checks require the current JWT provider to be Discord and the user to have an assigned alliance role; the `anon` database role has no direct reads of app tables or execution of app RPCs. Passing local policy tests does not validate future production changes.

## Local development and checks

```sh
npm ci
npm run dev
npm test
npm run build
deno check --no-lock --node-modules-dir=none supabase/functions/sync-sources/index.ts supabase/functions/scheduled-sync/index.ts
deno test --no-lock --node-modules-dir=none --allow-env supabase/functions/_shared/scheduled-handler.test.ts
```

Vite serves the app locally at its development URL. Production builds are written to `dist/`. `VITE_BASE_PATH` overrides the asset base, which defaults to `/tww/`.

### GitHub Pages deployments

GitHub Actions tests and builds pushes and pull requests to `dev` and `main`. Successful pushes deploy `dev` to https://xkrys.github.io/tww-dev/ via the separate `xkrys/tww-dev` Pages repository. For `main` pushes to deploy to https://xkrys.github.io/tww/, this workflow must first reach `main` and production Pages must use GitHub Actions as its source. Manual workflow runs on either configured branch also deploy.

The `dev-pages` environment is restricted to the `dev` branch and holds a deploy key with write access only to the separate hosting repository. The `github-pages` environment controls production deployment. The repository variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` contain only public browser configuration; builds fail if either is missing. Both sites connect to the live Supabase project and use Discord-only authorization and database RLS. Their URLs must be allowed in Supabase Auth redirect settings.

To check the development asset base locally:

```sh
npm ci
npm test
VITE_BASE_PATH=/tww-dev/ npm run build
```

The sync function's CORS allowlist supports Vite at `http://localhost:5173` or `http://127.0.0.1:5173` and local preview on port `8000`. Its preflight permits the `x-client-info` header sent by Supabase JS.

`.env.local` may provide `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; Vite embeds these public values in the browser bundle. The currently identified `.env.local` points to live production, so any local or hosted build using it is a production client and must not be used for writes before an administrator verifies access controls. The file is ignored by Git. `public/config.js` remains available for static hosting. The browser key must be protected by tested row-level security. Never put a service-role key, provider API key, password, or private alliance data in the client or this repository.

## Supabase setup

1. Treat the project configured in `.env.local` as production. Before connecting a preview or changing OAuth settings, have an administrator verify its access policies and approve the allowed test scope. Preserve the existing production redirect configuration unless a specific change is approved.
2. The app uses Discord sign-in only. Do not enable anonymous sign-in or a shared-password alternative. Every private-data request also requires a Discord provider claim and an explicit role in the private `alliance_private.roles` table. Never grant a role based on a selected player name.
3. Configure `public/config.js` with the project URL and public publishable/anon key. These values are visible to site visitors; row-level security is mandatory.
4. Access migrations through `202612230002_require_discord_provider.sql` are applied to the configured production project. For future schema changes, add a new versioned migration, inspect the remote history and access policies, and dry-run before applying:

   ```sh
   supabase link --project-ref <project-ref>
   supabase migration list --linked
   supabase db push --dry-run
   # Apply only after an administrator confirms the target and pending migration.
   supabase db push
   ```

5. Add provider settings directly in Supabase Edge Function Secrets; never commit them or paste credentials into chat. Required names are `MIGHTPULSE_API_KEY`, `MIGHTPULSE_KINGDOM_ID`, `MIGHTPULSE_ALLIANCE_TAG`, `JEABSLIST_API_KEY`, `JEABSLIST_KINGDOM_ID`, `JEABSLIST_ALLIANCE_ID`, `JEABSLIST_MAP_X`, `JEABSLIST_MAP_Y`, and `JEABSLIST_MAP_RADIUS`. Supabase supplies the URL, anon key, and service-role key to Edge Functions. Manual sync verifies the caller's Discord-backed council/admin role before using the service-role key.
6. Bootstrap the first admin only after verifying the Discord-linked Supabase Auth user ID in the provider dashboard. Insert that ID as `admin` into `alliance_private.roles` using the privileged SQL editor.
7. After applying and reviewing `202612240001_member_link_requests.sql`, an already-authorized Discord account can request a roster identity on the profile page. Council/admin users must independently verify the Discord ID before approving; a requester cannot approve or directly insert or update their own link. Pending requests do not create links or grant roles. Existing links remain intact. Users can refresh their verification status after approval.
8. Test Discord sign-in, assigned-member access, denial for unassigned or non-Discord sessions, profile linking, and provider sync against production only after an administrator approves the plan and verifies security.

### Twice-daily provider sync

The separate `scheduled-sync` Edge Function accepts only a Supabase secret API key named `automations`; it does not accept a Discord user JWT or publishable key. To activate the `00:00` and `12:00` UTC schedule:

1. Configure the provider settings above and enable `pg_cron` and `http` in the Supabase dashboard. Confirm the cron timezone is UTC.
2. Create a Supabase secret API key named `automations`. In the Vault UI, store the project URL as `tww_project_url` and that secret key as `tww_sync_automation_key`. Do not put either key in source control or chat.
3. Apply `supabase/schedules/sync-sources.sql` to the intended project after confirming these prerequisites. The script refuses to schedule if either Vault value is missing or cron is not configured for UTC.
4. Verify the job and a successful sync. Cron job history reports non-success HTTP responses as failures; check Edge Function logs for details. The job uses synchronous `http` rather than `pg_net` so the privileged API key is not stored in a readable request queue.

## Data behavior

- **Roster and hive map:** A council/admin member can invoke `sync-sources`. It merges MightPulse and Jeabslist member data by provider ID and stores normalized map coordinates. Provider adapters are server-side; API keys never reach the browser.
- **Member profile:** The authenticated user's roster entry is selected through `alliance_player_links`; users cannot create or change their own link.
- **Account menu:** The header badge shows the linked member name (or Discord name when unlinked), provides a shortcut to the profile, and signs out of the hub.
- **Schedule/events:** Stored in `public.alliance_events`; council/admin accounts can manage records through an authorized database client.
- **Hive assignments and Bear Trap records:** Tables and private reads are ready, but initial data and management workflows are not supplied. These panels intentionally show empty states until the alliance provides data.
- **Hive map:** Shows synced player coordinates, map entities, and assigned positions. The grass background is decorative and does not represent provider terrain.
- The sync function upserts source results and records their sync time. It does not delete old rows when providers omit a member.

Local tests use PGlite to simulate authorization policies and mock provider APIs. Passing them does not replace testing against the target Supabase project, its API gateway, Discord OAuth, or deployed Edge Functions.
