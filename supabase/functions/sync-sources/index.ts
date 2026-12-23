import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { fetchJeabslistMap, fetchJeabslistMembers, fetchMightPulse } from "../../../server/sources.mjs";
import { isAllowedOrigin, jsonResponse, preflightResponse } from "../../../server/cors.mjs";
import { mergeRosterSources, normalizeMapEntities } from "../../../server/private-data.mjs";
import { verifySyncAccess } from "../../../server/sync-auth.mjs";

function response(body: unknown, status: number, origin: string | null) {
  return jsonResponse(body, status, origin);
}

function required(name: string) {
  const value = Deno.env.get(name);
  if (!value?.trim()) throw new Error(`Missing ${name}`);
  return value.trim();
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

    const [mightPulse, jeabslist, map] = await Promise.all([
      fetchMightPulse({
        apiKey: required("MIGHTPULSE_API_KEY"),
        kingdomId: required("MIGHTPULSE_KINGDOM_ID"),
        allianceTag: required("MIGHTPULSE_ALLIANCE_TAG"),
      }),
      fetchJeabslistMembers({
        apiKey: required("JEABSLIST_API_KEY"),
        kingdomId: required("JEABSLIST_KINGDOM_ID"),
        allianceId: required("JEABSLIST_ALLIANCE_ID"),
      }),
      fetchJeabslistMap({
        apiKey: required("JEABSLIST_API_KEY"),
        kingdomId: required("JEABSLIST_KINGDOM_ID"),
        x: required("JEABSLIST_MAP_X"),
        y: required("JEABSLIST_MAP_Y"),
        radius: required("JEABSLIST_MAP_RADIUS"),
      }),
    ]);

    const syncedAt = new Date().toISOString();
    const roster = mergeRosterSources(jeabslist.members, mightPulse.members)
      .filter((member) => member.name)
      .map((member) => ({
        id: member.id,
        governor_name: member.name,
        role: member.role == null ? null : String(member.role),
        town_center_level: member.townCenterLevel,
        power: member.power,
        kills: member.kills,
        troops: member.troops ?? {},
        coordinates: member.coordinates,
        source: member.sources.join(", "),
        age_seconds: member.ageSeconds,
        synced_at: syncedAt,
      }));
    if (roster.length === 0) return response({ error: "Providers returned no usable roster entries" }, 502, origin);

    const serviceClient = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: rosterError } = await serviceClient.from("alliance_roster").upsert(roster, { onConflict: "id" });
    if (rosterError) throw new Error("Roster storage failed");

    const entities = normalizeMapEntities(map.entities).map((entity) => ({ ...entity, synced_at: syncedAt }));
    if (entities.length > 0) {
      const { error: mapError } = await serviceClient.from("alliance_hive_entities").upsert(entities, { onConflict: "id" });
      if (mapError) throw new Error("Map storage failed");
    }

    return response({
      rosterCount: roster.length,
      mapCount: entities.length,
      mapTruncated: map.truncated,
      mapRefreshing: map.refreshing,
    }, 200, origin);
  } catch (error) {
    console.error("sync-sources failed", error instanceof Error ? error.message : "Unknown error");
    return response({ error: "Source synchronization failed; check the configured secrets and provider availability" }, 502, origin);
  }
});
