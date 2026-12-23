import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import type { AllianceRole, TabName } from "../types";
import {
  emptyPrivateData,
  loadPrivateData,
  type PanelState,
  type PrivateDataSnapshot,
  type RosterRow,
} from "../lib/private-data";
import { createTwwSupabaseClient, type TwwSupabaseClient } from "../lib/supabase";
import { formatNumber } from "../domain/calculator";

const INITIAL_STATUS = "Sign in to view roster, hive, schedule, and records.";

export interface PrivateAccessState {
  client: TwwSupabaseClient | null;
  session: Session | null;
  role: AllianceRole | null;
  data: PrivateDataSnapshot;
  status: string;
  accessResolved: boolean;
  working: boolean;
  memberPassword: string;
  setMemberPassword: (value: string) => void;
  signInWithDiscord: () => Promise<void>;
  startMemberSession: () => Promise<void>;
  signOut: () => Promise<void>;
  unlockMemberAccess: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  syncSources: () => Promise<void>;
}

export function usePrivateAccess(): PrivateAccessState {
  const client = useMemo(createTwwSupabaseClient, []);
  const generation = useRef(0);
  const mounted = useRef(true);
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<AllianceRole | null>(null);
  const [data, setData] = useState(() => emptyPrivateData("locked"));
  const [status, setStatus] = useState(INITIAL_STATUS);
  const [accessResolved, setAccessResolved] = useState(false);
  const [working, setWorking] = useState(false);
  const [memberPassword, setMemberPassword] = useState("");

  const refreshAccess = useCallback(async (nextSession: Session | null) => {
    const request = ++generation.current;
    const isCurrent = () => mounted.current && request === generation.current;
    setSession(nextSession);
    setRole(null);
    setAccessResolved(false);
    setData(emptyPrivateData("locked"));
    if (nextSession) setStatus("Checking your alliance access...");

    if (!nextSession) {
      if (isCurrent()) {
        setStatus(INITIAL_STATUS);
        setAccessResolved(true);
      }
      return;
    }

    if (!client) return;
    try {
      const { data: roleData, error } = await client.rpc("alliance_role");
      if (error) throw error;
      if (!isCurrent()) return;

      if (!roleData) {
        const isAnonymous = Boolean(nextSession.user.is_anonymous);
        setStatus(isAnonymous
          ? "Enter the member password to unlock data for this session."
          : "This Discord account has no alliance role. Contact an administrator.");
        setAccessResolved(true);
        return;
      }

      setRole(roleData);
      setStatus(`Signed in with ${roleData} access. Provider credentials and private data remain server-side.`);
      setData(emptyPrivateData("loading"));
      setAccessResolved(true);
      const privateData = await loadPrivateData(client, nextSession.user.id);
      if (isCurrent()) setData(privateData);
    } catch (error) {
      if (!isCurrent()) return;
      reportAccessError(error, setStatus);
      setData(emptyPrivateData("error"));
      setAccessResolved(true);
    }
  }, [client]);

  useEffect(() => {
    mounted.current = true;
    if (!client) {
      setStatus("Private data is not configured for this site yet. Contact the alliance administrator.");
      setData(emptyPrivateData("locked"));
      setAccessResolved(true);
      return () => {
        mounted.current = false;
        generation.current++;
      };
    }

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, nextSession) => {
      void refreshAccess(nextSession);
    });
    void client.auth.getSession()
      .then(({ data: sessionData, error }) => {
        if (error) throw error;
        return refreshAccess(sessionData.session);
      })
      .catch((error: unknown) => {
        if (!mounted.current) return;
        reportAccessError(error, setStatus);
        setData(emptyPrivateData("error"));
        setAccessResolved(true);
      });

    return () => {
      mounted.current = false;
      generation.current++;
      subscription.unsubscribe();
    };
  }, [client, refreshAccess]);

  const signInWithDiscord = useCallback(async () => {
    if (!client) return;
    setWorking(true);
    setStatus("Redirecting to Discord...");
    try {
      const { error } = await client.auth.signInWithOAuth({
        provider: "discord",
        options: { redirectTo: `${window.location.origin}${window.location.pathname}` },
      });
      if (error) throw error;
    } catch (error) {
      reportAccessError(error, setStatus);
    } finally {
      setWorking(false);
    }
  }, [client]);

  const startMemberSession = useCallback(async () => {
    if (!client) return;
    setWorking(true);
    setStatus("Starting a private member session...");
    try {
      const { error } = await client.auth.signInAnonymously();
      if (error) throw error;
    } catch (error) {
      reportAccessError(error, setStatus);
    } finally {
      setWorking(false);
    }
  }, [client]);

  const signOut = useCallback(async () => {
    if (!client) return;
    setWorking(true);
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
      await refreshAccess(null);
    } catch (error) {
      reportAccessError(error, setStatus);
    } finally {
      setWorking(false);
    }
  }, [client, refreshAccess]);

  const unlockMemberAccess = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!client) return;
    setWorking(true);
    try {
      const { data: accepted, error } = await client.rpc("unlock_alliance", { candidate: memberPassword });
      setMemberPassword("");
      if (error) throw error;
      if (!accepted) {
        setStatus("The password was not accepted. Check with an administrator if access remains locked.");
        return;
      }
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      await refreshAccess(sessionData.session);
    } catch (error) {
      setMemberPassword("");
      reportAccessError(error, setStatus);
    } finally {
      setWorking(false);
    }
  }, [client, memberPassword, refreshAccess]);

  const userId = session?.user.id;
  const syncSources = useCallback(async () => {
    if (!client || !userId) return;
    setWorking(true);
    setStatus("Syncing private roster and map data...");
    try {
      const { data: syncResult, error } = await client.functions.invoke<{
        rosterCount: number;
        mapCount: number;
      }>("sync-sources", { body: {} });
      if (error) throw error;
      if (!syncResult) throw new Error("The sync service returned no result.");
      setStatus(`Sync complete: ${syncResult.rosterCount} roster entries and ${syncResult.mapCount} map entities.`);
      const privateData = await loadPrivateData(client, userId);
      if (mounted.current) setData(privateData);
    } catch (error) {
      reportAccessError(error, setStatus);
    } finally {
      setWorking(false);
    }
  }, [client, userId]);

  return {
    client,
    session,
    role,
    data,
    status,
    accessResolved,
    working,
    memberPassword,
    setMemberPassword,
    signInWithDiscord,
    startMemberSession,
    signOut,
    unlockMemberAccess,
    syncSources,
  };
}

export function reportAccessError(error: unknown, setStatus: (message: string) => void) {
  const details = typeof error === "object" && error !== null ? error : null;
  const code = details && "code" in details && typeof details.code === "string" ? details.code : undefined;
  const status = details && "status" in details && typeof details.status === "number" ? details.status : undefined;

  console.error("Private access error", { code: code ?? "unknown", status: status ?? null });
  if (code === "PGRST202" || code === "42883") {
    setStatus("The alliance_role access check is missing from this Supabase project's API schema. Ask an administrator to apply the access migration and reload the schema cache.");
  } else if (status === 401 || code === "PGRST301") {
    setStatus("Your Discord session could not be verified. Sign out and sign in again.");
  } else if (status === 403 || code === "42501") {
    setStatus("Your account is signed in, but alliance access is unavailable. Ask an administrator to verify your role and database permissions.");
  } else {
    setStatus("Private access could not be verified. Check your connection and contact an administrator if it continues.");
  }
}

interface AccessNoticeProps {
  access: PrivateAccessState;
  mode?: "dashboard" | "gate";
}

export function AccessNotice({ access, mode = "dashboard" }: AccessNoticeProps) {
  const showMemberForm = Boolean(access.session?.user.is_anonymous && access.accessResolved && !access.role);
  const content = (
    <>
      <div className="private-access-content">
        <strong>{mode === "gate" ? "Sign-in required" : "Private alliance access"}</strong>
        <p role="status" aria-live="polite">{access.status}</p>
        <div className="private-access-actions">
          {!access.session && <>
            <button className="btn btn-small" type="button" disabled={!access.client || access.working} onClick={() => void access.signInWithDiscord()}>
              Sign in with Discord
            </button>
            <button className="btn btn-small" type="button" disabled={!access.client || access.working} onClick={() => void access.startMemberSession()}>
              Member access
            </button>
          </>}
          {access.session && <button className="btn btn-small btn-ghost" type="button" disabled={access.working} onClick={() => void access.signOut()}>Sign out</button>}
          {mode === "dashboard" && (access.role === "admin" || access.role === "council") &&
            <button className="btn btn-small" type="button" disabled={access.working} onClick={() => void access.syncSources()}>
              Sync roster &amp; map
            </button>}
        </div>
        {showMemberForm && (
          <form className="member-access-form" onSubmit={(event) => void access.unlockMemberAccess(event)}>
            <label htmlFor="member-password">Alliance member password</label>
            <input
              id="member-password"
              name="password"
              type="password"
              autoComplete="current-password"
              maxLength={72}
              required
              value={access.memberPassword}
              onChange={(event) => access.setMemberPassword(event.currentTarget.value)}
            />
            <button className="btn btn-small btn-primary" type="submit" disabled={access.working}>Unlock private data</button>
          </form>
        )}
      </div>
    </>
  );

  if (mode === "gate") {
    return (
      <main className="auth-gate">
        <section className="auth-card" aria-labelledby="auth-title">
          <a className="brand auth-brand" href="#auth-title" aria-label="The Wicked Wounded">
            <span className="brand-mark" aria-hidden="true">W</span>
            <span><strong>THE WICKED WOUNDED</strong><small>ALLIANCE HUB <span>·</span> KINGDOM 2406</small></span>
          </a>
          <p className="eyebrow">MEMBERS ONLY / 2406</p>
          <h1 className="auth-title" id="auth-title">Your alliance.<br /><em>Your signal.</em></h1>
          <p className="auth-description">Sign in is required before entering the alliance hub. Private data is protected by server-side access policies.</p>
          <div className="auth-access">{content}</div>
        </section>
      </main>
    );
  }

  return (
    <div className="notice private-access">
      <span className="notice-icon" aria-hidden="true">i</span>
      {content}
    </div>
  );
}

interface PrivateDataPanelsProps {
  activeTab: TabName;
  data: PrivateDataSnapshot;
  access: PrivateAccessState;
}

export function PrivateDataPanels({ activeTab, data, access }: PrivateDataPanelsProps) {
  const hiveRows = [
    ...data.hiveEntities.rows.map((entity) => ({
      category: entity.entity_type,
      name: entity.id,
      x: entity.x,
      y: entity.y,
    })),
    ...data.hiveAssignments.rows.map((assignment) => ({
      category: "Assigned member",
      name: assignment.governor_name,
      x: assignment.assigned_x,
      y: assignment.assigned_y,
    })),
  ];
  const hiveStatus = data.hiveEntities.status === "error" || data.hiveAssignments.status === "error"
    ? "error"
    : data.hiveEntities.status === "loading" || data.hiveAssignments.status === "loading"
      ? "loading"
      : data.hiveEntities.status === "locked" || data.hiveAssignments.status === "locked"
        ? "locked"
        : "ready";

  return (
    <>
      <section id="tab-profile" className={`panel${activeTab === "profile" ? " active" : ""}`} aria-labelledby="profile-title">
        <div className="page-heading">
          <p className="eyebrow">MEMBER PROFILE</p>
          <h1 id="profile-title">Your <em>profile.</em></h1>
          <p>Your alliance details, when linked to your member account.</p>
        </div>
        <PrivateTable
          title="Alliance profile"
          state={data.profile}
          emptyMessage="No alliance profile is linked to this account yet. Ask a council member to link your sign-in to your roster entry."
          columns={[
            { label: "Governor", value: (row) => row.governor_name },
            { label: "Role", value: (row) => row.role },
            { label: "Town center", value: (row) => row.town_center_level },
            { label: "Power", value: (row) => row.power === null ? null : formatNumber(row.power) },
            { label: "Kills", value: (row) => row.kills === null ? null : formatNumber(row.kills) },
            { label: "Coordinates", value: (row) => coordinates(row.coordinates) },
          ]}
        />
        <AccessNotice access={access} />
      </section>
      <section id="tab-roster" className={`panel${activeTab === "roster" ? " active" : ""}`} aria-label="Alliance roster">
        <PrivateTable
          title="Alliance roster"
          state={data.roster}
          emptyMessage="No roster has been synced yet. A council member can sync provider data from the Overview."
          columns={[
            { label: "Governor", value: (row) => row.governor_name },
            { label: "Role", value: (row) => row.role },
            { label: "Town center", value: (row) => row.town_center_level },
            { label: "Power", value: (row) => row.power === null ? null : formatNumber(row.power) },
            { label: "Kills", value: (row) => row.kills === null ? null : formatNumber(row.kills) },
            { label: "Coordinates", value: (row) => coordinates(row.coordinates) },
          ]}
        />
      </section>
      <section id="tab-hive" className={`panel${activeTab === "hive" ? " active" : ""}`} aria-label="Hive map">
        <PrivateTable
          title="Hive map & assigned positions"
          state={{ status: hiveStatus, rows: hiveRows }}
          emptyMessage="No map or assigned positions have been synced yet."
          columns={[
            { label: "Type", value: (row) => row.category },
            { label: "Entity / member", value: (row) => row.name },
            { label: "X", value: (row) => row.x },
            { label: "Y", value: (row) => row.y },
          ]}
        />
      </section>
      <section id="tab-schedule" className={`panel${activeTab === "schedule" ? " active" : ""}`} aria-label="Events and schedule">
        <PrivateTable
          title="Alliance schedule & events"
          state={data.schedule}
          emptyMessage="No schedule events have been added yet."
          columns={[
            { label: "Event", value: (row) => row.title },
            { label: "Starts", value: (row) => formatDate(row.starts_at) },
            { label: "Details", value: (row) => row.details },
          ]}
        />
      </section>
      <section id="tab-records" className={`panel${activeTab === "records" ? " active" : ""}`} aria-label="Bear Trap records">
        <PrivateTable
          title="Bear Trap records"
          state={data.records}
          emptyMessage="No Bear Trap records have been added yet."
          columns={[
            { label: "Date", value: (row) => row.record_date },
            { label: "Trap", value: (row) => row.trap },
            { label: "Place", value: (row) => row.podium },
            { label: "Governor", value: (row) => row.governor_name },
            { label: "Damage", value: (row) => formatNumber(row.damage) },
            { label: "Details", value: (row) => row.details },
          ]}
        />
      </section>
    </>
  );
}

interface TableColumn<T> {
  label: string;
  value: (row: T) => ReactNode;
}

interface PrivateTableProps<T> {
  title: string;
  state: PanelState<T>;
  emptyMessage: string;
  columns: TableColumn<T>[];
}

function PrivateTable<T>({ title, state, emptyMessage, columns }: PrivateTableProps<T>) {
  let content: ReactNode;
  if (state.status === "locked") {
    content = <p className="muted">Sign in with Discord or use member access to view private alliance data.</p>;
  } else if (state.status === "loading") {
    content = <p className="muted" role="status">Loading private alliance data...</p>;
  } else if (state.status === "error") {
    content = <p className="muted">The data could not be loaded. Try again later or contact a council member.</p>;
  } else if (state.rows.length === 0) {
    content = <p className="muted">{emptyMessage}</p>;
  } else {
    content = (
      <div className="table-wrap">
        <table>
          <thead><tr>{columns.map((column) => <th key={column.label}>{column.label}</th>)}</tr></thead>
          <tbody>{state.rows.map((row, index) => (
            <tr key={rowKey(row, index)}>{columns.map((column) => <td key={column.label}>{column.value(row) ?? "—"}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
    );
  }

  return <div className="card private-data-card"><h2>{title}</h2>{content}</div>;
}

function rowKey(row: unknown, index: number): string | number {
  if (row && typeof row === "object" && "id" in row && typeof row.id === "string") return row.id;
  return index;
}

function coordinates(value: RosterRow["coordinates"]): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const x = value.x;
  const y = value.y;
  if (x === undefined || y === undefined) return null;
  return `${x}, ${y}`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
