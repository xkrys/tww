import type { Json } from "./types";

type Table<Row> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      alliance_roster: Table<{
        id: string;
        governor_name: string;
        role: string | null;
        town_center_level: number | null;
        power: number | null;
        kills: number | null;
        troops: Json;
        coordinates: Json | null;
        source: string;
        age_seconds: number | null;
        synced_at: string;
      }>;
      alliance_player_links: Table<{
        user_id: string;
        player_id: string;
        linked_at: string;
      }>;
      alliance_hive_entities: Table<{
        id: string;
        entity_type: string;
        x: number;
        y: number;
        synced_at: string;
      }>;
      alliance_hive_assignments: Table<{
        player_id: string;
        governor_name: string;
        assigned_x: number;
        assigned_y: number;
        notes: string;
        updated_at: string;
      }>;
      alliance_events: Table<{
        id: string;
        title: string;
        starts_at: string;
        details: string;
      }>;
      alliance_records: Table<{
        id: string;
        record_date: string;
        trap: string;
        podium: number | null;
        governor_name: string;
        damage: number;
        details: string;
      }>;
    };
    Views: Record<string, never>;
    Functions: {
      alliance_role: {
        Args: Record<string, never>;
        Returns: "member" | "council" | "admin" | null;
      };
      my_player_link_request: {
        Args: Record<string, never>;
        Returns: { player_id: string; status: "pending" | "rejected" | "approved" }[];
      };
      request_player_link: { Args: { target_player_id: string }; Returns: undefined };
      pending_player_link_requests: {
        Args: Record<string, never>;
        Returns: { user_id: string; player_id: string; governor_name: string; discord_id: string; discord_name: string }[];
      };
      review_player_link_request: { Args: { target_user_id: string; expected_player_id: string; approve: boolean }; Returns: undefined };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
