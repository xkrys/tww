import { useEffect, useId, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import type { AllianceRole } from "../types";
import type { PanelState, ProfileRow } from "../lib/private-data";

interface Props {
  session: Session | null;
  role: AllianceRole;
  profile: PanelState<ProfileRow>;
  working: boolean;
  status: string;
  onProfile: () => void;
  onSignOut: () => Promise<void>;
}

export function ProfileMenu({ session, role, profile, working, status, onProfile, onSignOut }: Props) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const metadata = session?.user.user_metadata;
  const discordName = [metadata?.full_name, metadata?.name, metadata?.user_name, metadata?.preferred_username]
    .find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim();
  const profileName = profile.status === "ready" ? profile.rows[0]?.governor_name.trim() : undefined;
  const name = profileName || discordName || "Alliance member";
  const initial = Array.from(name)[0]?.toLocaleUpperCase() || "?";

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false);
        setSigningOut(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        setSigningOut(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function close() {
    setOpen(false);
    setSigningOut(false);
  }

  return (
    <div
      className="account"
      ref={containerRef}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <button
        ref={buttonRef}
        className="account-trigger"
        type="button"
        aria-label={`Account menu for ${name}`}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => open ? close() : setOpen(true)}
      >
        <span className="account-avatar" aria-hidden="true">{initial}</span>
        <span className="account-name">{name}</span>
        <span className="account-chevron" aria-hidden="true">⌄</span>
      </button>
      <div id={menuId} className="account-panel" aria-label="Account options" hidden={!open}>
        <div className="account-details">
          <strong>{name}</strong>
          <span>Discord · <span className="account-role">{role}</span> access</span>
        </div>
        <button type="button" className="account-action" onClick={() => { close(); onProfile(); }}>
          Your profile <span aria-hidden="true">→</span>
        </button>
        <button
          type="button"
          className="account-action account-signout"
          disabled={working}
          onClick={() => { setSigningOut(true); void onSignOut(); }}
        >
          {working && signingOut ? "Signing out…" : "Sign out"}
        </button>
        {signingOut && !working && <p className="account-status" role="status">{status}</p>}
      </div>
    </div>
  );
}
