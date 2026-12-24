import type { Database } from "../database.types";
import type { TwwSupabaseClient } from "./supabase";

type Tables = Database["public"]["Tables"];
export type RosterRow = Pick<Tables["alliance_roster"]["Row"],
  "id" | "governor_name" | "role" | "town_center_level" | "power" | "kills" | "coordinates">;
export type ProfileRow = RosterRow;
export type HiveEntityRow = Pick<Tables["alliance_hive_entities"]["Row"], "id" | "entity_type" | "x" | "y">;
export type HiveAssignmentRow = Pick<Tables["alliance_hive_assignments"]["Row"],
  "player_id" | "governor_name" | "assigned_x" | "assigned_y">;
export type EventRow = Pick<Tables["alliance_events"]["Row"], "title" | "starts_at" | "details">;
export type RecordRow = Pick<Tables["alliance_records"]["Row"],
  "record_date" | "trap" | "podium" | "governor_name" | "damage" | "details">;

export type PanelState<T> = {
  status: "locked" | "loading" | "error" | "ready";
  rows: T[];
};

export interface PrivateDataSnapshot {
  profile: PanelState<ProfileRow>;
  roster: PanelState<RosterRow>;
  hiveEntities: PanelState<HiveEntityRow>;
  hiveAssignments: PanelState<HiveAssignmentRow>;
  schedule: PanelState<EventRow>;
  records: PanelState<RecordRow>;
}

export function emptyPrivateData(status: PanelState<never>["status"]): PrivateDataSnapshot {
  const panel = <T,>(): PanelState<T> => ({ status, rows: [] });
  return {
    profile: panel(),
    roster: panel(),
    hiveEntities: panel(),
    hiveAssignments: panel(),
    schedule: panel(),
    records: panel(),
  };
}

async function loadRows<T>(
  section: string,
  query: PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<PanelState<T>> {
  try {
    const { data, error } = await query;
    if (error) throw error;
    return { status: "ready", rows: data ?? [] };
  } catch (error) {
    console.error(`Failed to load ${section} data`, error instanceof Error ? error.message : "Unknown error");
    return { status: "error", rows: [] };
  }
}

async function loadProfile(client: TwwSupabaseClient, userId: string): Promise<PanelState<ProfileRow>> {
  try {
    const { data: link, error: linkError } = await client.from("alliance_player_links")
      .select("player_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (linkError) throw linkError;
    if (!link) return { status: "ready", rows: [] };

    const { data: profile, error: profileError } = await client.from("alliance_roster")
      .select("id,governor_name,role,town_center_level,power,kills,coordinates")
      .eq("id", link.player_id)
      .maybeSingle();
    if (profileError) throw profileError;
    return { status: "ready", rows: profile ? [profile] : [] };
  } catch (error) {
    console.error("Failed to load profile data", error instanceof Error ? error.message : "Unknown error");
    return { status: "error", rows: [] };
  }
}

export async function loadPrivateData(client: TwwSupabaseClient, userId: string): Promise<PrivateDataSnapshot> {
  const [profile, roster, hiveEntities, hiveAssignments, schedule, records] = await Promise.all([
    loadProfile(client, userId),
    loadRows("roster", client.from("alliance_roster")
      .select("id,governor_name,role,town_center_level,power,kills,coordinates")
      .order("governor_name")),
    loadRows("hive map", client.from("alliance_hive_entities")
      .select("id,entity_type,x,y")
      .order("entity_type")),
    loadRows("hive assignments", client.from("alliance_hive_assignments")
      .select("player_id,governor_name,assigned_x,assigned_y")
      .order("governor_name")),
    loadRows("schedule", client.from("alliance_events")
      .select("title,starts_at,details")
      .order("starts_at")),
    loadRows("records", client.from("alliance_records")
      .select("record_date,trap,podium,governor_name,damage,details")
      .order("record_date", { ascending: false })),
  ]);
  return { profile, roster, hiveEntities, hiveAssignments, schedule, records };
}
