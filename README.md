# [TWW] Alliance hub prototype

This repository currently contains a mobile-first, public, static prototype. The Bear Trap calculator runs in the browser; its inputs are saved locally. Screenshot recognition runs in the browser but downloads the OCR library and language files from a third-party CDN.

**This is not a private alliance website.** The roster, hive map, schedule and records are deliberately unavailable until a backend with server-enforced member access is implemented. Do not add credentials, passwords, API keys, roster data, map data, or other protected alliance information to this public repository or static hosting.

## Run locally

Serve this directory with any static HTTP server, for example `python3 -m http.server`, and open the resulting local URL. Do not deploy the prototype as a private alliance service.

## Work still required

- Configure GitHub Pages and Supabase with Discord OAuth for individual council and admin accounts and anonymous sessions for the shared-password member gate. Identity selection is a convenience, not proof of identity. A shared Supabase account alone is insufficient: anyone using it could change its password.
- `supabase/migrations/202612230001_access.sql` is an **unconnected authorization foundation**, not a deployment-ready service. It has local database tests but has not been tested against Supabase, its API gateway, Discord OAuth, or a deployed client. Do not deploy it or store alliance data until those end-to-end checks and a security review are complete.
- The migration checks Discord-linked account IDs against a private role table; Discord sign-in alone grants no privileges. Council can manage events and private planning and assign member/council roles, but cannot modify an admin. Admins alone can assign admin roles and change the shared password. Password rotation revokes existing member grants; grants expire after seven days. Eight failed password attempts globally lock the gate for 15 minutes, which also makes deliberate denial of service possible. Production needs additional abuse protection such as CAPTCHA and monitored rate limits.
- To bootstrap the first admin after proper deployment and Discord setup, the project owner must verify the intended Discord-linked Supabase Auth user ID in the provider dashboard, then insert that ID as `admin` into `alliance_private.roles` using the privileged SQL editor. Never grant a role based solely on a selected player name. The password-change interface and full bootstrap workflow are not implemented.
- Integrate MightPulse and Jeabslist on the server with credentials held in the hosting provider's secret store. `server/sources.mjs` contains unconnected adapters for their alliance and map endpoints; map refreshes may be asynchronous and responses can be truncated or stale. Never run these adapters in the browser or store keys in this repository. No sync job or protected data endpoint is connected yet.
- Define private storage and synchronization for assigned hive positions, events, schedules and historical records; these are not supplied automatically by the source APIs.
- Implement the requested language translations and locale-aware formatting.

Run local database-policy and source adapter checks with `npm ci` followed by `npm test`. The database tests simulate Supabase Auth and do not replace testing against a real Supabase project.
