import { withSupabase } from "npm:@supabase/server@1.10.0";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.121.0";

export function makeScheduledSyncHandler(runSync: (client: SupabaseClient) => Promise<unknown>) {
  return withSupabase({ auth: "secret:automations" }, async (request, context) => {
    if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
    try {
      return Response.json(await runSync(context.supabaseAdmin));
    } catch (error) {
      console.error("Scheduled provider sync failed", error instanceof Error ? error.message : "Unknown error");
      return Response.json({ error: "Source synchronization failed" }, { status: 502 });
    }
  });
}
