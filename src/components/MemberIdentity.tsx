import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Database } from "../database.types";
import type { TwwSupabaseClient } from "../lib/supabase";
import type { AllianceRole } from "../types";

type Request = Database["public"]["Functions"]["my_player_link_request"]["Returns"][number];
type PendingRequest = Database["public"]["Functions"]["pending_player_link_requests"]["Returns"][number];
type Member = Pick<Database["public"]["Tables"]["alliance_roster"]["Row"], "id" | "governor_name">;

interface Props {
  client: TwwSupabaseClient;
  role: AllianceRole;
  linked: boolean;
  refreshProfile: () => Promise<void>;
}

export function MemberIdentity({ client, role, linked, refreshProfile }: Props) {
  const [members, setMembers] = useState<Member[]>([]);
  const [request, setRequest] = useState<Request | null>(null);
  const [pending, setPending] = useState<PendingRequest[]>([]);
  const [selected, setSelected] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  const staff = role === "admin" || role === "council";

  const load = useCallback(async () => {
    setState("loading");
    try {
      const [roster, ownRequest, reviews] = await Promise.all([
        client.from("alliance_roster").select("id,governor_name").order("governor_name"),
        client.rpc("my_player_link_request"),
        staff ? client.rpc("pending_player_link_requests") : Promise.resolve({ data: [], error: null }),
      ]);
      if (roster.error || ownRequest.error || reviews.error) {
        console.error("Failed to load member identity requests", {
          roster: roster.error?.code,
          request: ownRequest.error?.code,
          reviews: reviews.error?.code,
        });
        setState("error");
        return;
      }
      setMembers(roster.data ?? []);
      setRequest(ownRequest.data?.[0] ?? null);
      setPending(reviews.data ?? []);
      setState("ready");
    } catch {
      console.error("Failed to load member identity requests");
      setState("error");
    }
  }, [client, staff]);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setWorking(true);
    setMessage("");
    try {
      const { error } = await client.rpc("request_player_link", { target_player_id: selected });
      if (error) throw error;
      setMessage("Request sent. A council member must verify it before your profile is linked.");
      await load();
    } catch {
      console.error("Member link request failed");
      setMessage("The request could not be submitted. The member may already be linked; contact council if it continues.");
    } finally {
      setWorking(false);
    }
  }

  async function review(userId: string, playerId: string, approve: boolean) {
    setWorking(true);
    setMessage("");
    try {
      const { error } = await client.rpc("review_player_link_request", {
        target_user_id: userId, expected_player_id: playerId, approve,
      });
      if (error) throw error;
      setMessage(approve ? "Member link approved." : "Member link declined.");
      await Promise.all([load(), refreshProfile()]);
    } catch {
      console.error("Member link review failed");
      setMessage("The request could not be reviewed. Refresh the list, check the account and member are not already linked, and ask another council member to review your own request.");
    } finally {
      setWorking(false);
    }
  }

  if (state === "loading") return <div className="card"><p role="status">Loading member identity…</p></div>;
  if (state === "error" && linked && !staff) return null;
  if (state === "error") return (
    <div className="card">
      <h2>Member identity</h2>
      <p className="muted">Member selection could not be loaded. Try again or ask an administrator to check the member-link migration.</p>
      <button className="btn btn-small" type="button" onClick={() => void load()}>Try again</button>
    </div>
  );

  return (
    <>
      {!linked && (
        <div className="card">
          <h2>Identify your member</h2>
          <p className="card-description">Choose your alliance member. Council must verify the request before it links your profile.</p>
          {request?.status === "pending" && (
            <>
              <p role="status">Awaiting council verification for {members.find((member) => member.id === request.player_id)?.governor_name ?? "your selected member"}.</p>
              <button className="btn btn-small btn-ghost" type="button" disabled={working} onClick={() => void Promise.all([load(), refreshProfile()])}>Refresh verification status</button>
            </>
          )}
          {request?.status === "rejected" && <p role="status">Your previous request was declined. Choose a member and submit again, or contact council.</p>}
          {members.length === 0 ? <p className="muted">No members are available yet. Ask council to sync the roster.</p> : (
            <form className="member-identity-form" onSubmit={(event) => void submit(event)}>
              <label htmlFor="member-choice">Alliance member</label>
              <select id="member-choice" required value={selected} onChange={(event) => setSelected(event.target.value)} disabled={working}>
                <option value="">Select a member</option>
                {members.map((member) => <option key={member.id} value={member.id}>{member.governor_name} ({member.id})</option>)}
              </select>
              <button className="btn btn-primary" type="submit" disabled={working || !selected}>
                {request?.status === "pending" ? "Change request" : "Request verification"}
              </button>
            </form>
          )}
        </div>
      )}
      {staff && (
        <div className="card">
          <h2>Member verification</h2>
          <p className="card-description">Verify the Discord ID with the member before approving. Another council member must approve your own request.</p>
          <button className="btn btn-small btn-ghost" type="button" disabled={working} onClick={() => void load()}>Refresh requests</button>
          {pending.length === 0 ? <p className="muted">No requests awaiting verification.</p> : (
            <ul className="identity-requests">
              {pending.map((item) => (
                <li key={item.user_id}>
                  <strong>{item.governor_name}</strong>
                  <span>Discord: {item.discord_name || "Unknown name"} ({item.discord_id})</span>
                  <span>Account: {item.user_id}</span>
                  <div className="private-access-actions">
                    <button className="btn btn-small btn-primary" type="button" disabled={working} onClick={() => void review(item.user_id, item.player_id, true)}>Approve {item.governor_name}</button>
                    <button className="btn btn-small btn-ghost" type="button" disabled={working} onClick={() => void review(item.user_id, item.player_id, false)}>Decline {item.governor_name}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {message && <p className="notice" role="status">{message}</p>}
    </>
  );
}
