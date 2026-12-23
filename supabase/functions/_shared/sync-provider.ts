import type { SupabaseClient } from "npm:@supabase/supabase-js@2.121.0";
import { fetchJeabslistMap, fetchJeabslistMembers, fetchMightPulse } from "../../../server/sources.mjs";
import { mergeRosterSources, normalizeMapEntities } from "../../../server/private-data.mjs";

export function required(name: string) {
  const value = Deno.env.get(name);
  if (!value?.trim()) throw new Error(`Missing ${name}`);
  return value.trim();
}

export async function syncProviderData(serviceClient: SupabaseClient) {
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
  if (roster.length === 0) throw new Error("Providers returned no usable roster entries");

  const { error: rosterError } = await serviceClient.from("alliance_roster").upsert(roster, { onConflict: "id" });
  if (rosterError) throw new Error("Roster storage failed");

  const entities = normalizeMapEntities(map.entities).map(
    (entity: { id: string; entity_type: string; x: number; y: number }) => ({ ...entity, synced_at: syncedAt }),
  );
  if (entities.length > 0) {
    const { error: mapError } = await serviceClient.from("alliance_hive_entities").upsert(entities, { onConflict: "id" });
    if (mapError) throw new Error("Map storage failed");
  }

  return {
    rosterCount: roster.length,
    mapCount: entities.length,
    mapTruncated: map.truncated,
    mapRefreshing: map.refreshing,
  };
}
