import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { isAllowedOrigin, jsonResponse, preflightResponse } from "../../../server/cors.mjs";
import { verifySyncAccess } from "../../../server/sync-auth.mjs";
import { required, syncProviderData } from "../_shared/sync-provider.ts";

function response(body: unknown, status: number, origin: string | null) {
  return jsonResponse(body, status, origin);
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin");
  if (!isAllowedOrigin(origin)) return response({ error: "Origin not allowed" }, 403, null);
  if (request.method === "OPTIONS") return preflightResponse(origin);
  if (request.method !== "POST") return response({ error: "Method not allowed" }, 405, origin);

  const authorization = request.headers.get("Authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  if (!match) return response({ error: "Sign in is required" }, 401, origin);

  try {
    const url = required("SUPABASE_URL");
    const anonKey = required("SUPABASE_ANON_KEY");
    const serviceRoleKey = required("SUPABASE_SERVICE_ROLE_KEY");
    const userClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${match[1]}` } },
    });
    const access = await verifySyncAccess(userClient, match[1]);
    if (!access.authorized) return response({ error: access.message }, access.status, origin);

    const serviceClient = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    return response(await syncProviderData(serviceClient), 200, origin);
  } catch (error) {
    console.error("sync-sources failed", error instanceof Error ? error.message : "Unknown error");
    return response({ error: "Source synchronization failed; check the configured secrets and provider availability" }, 502, origin);
  }
});
