import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/App.tsx";
import { AccessNotice, PrivateDataPanels, reportAccessError } from "../src/components/PrivateAccess.tsx";
import { ProfileMenu } from "../src/components/ProfileMenu.tsx";
import { emptyPrivateData } from "../src/lib/private-data.ts";
import { createTwwSupabaseClient } from "../src/lib/supabase.ts";

function accessState() {
  return {
    client: null,
    session: null,
    role: null,
    data: emptyPrivateData("ready"),
    status: "Private data is not configured.",
    accessResolved: true,
    working: false,
    signInWithDiscord: async () => {},
    signOut: async () => {},
    syncSources: async () => {},
    refreshProfile: async () => {},
  };
}

test("private data tables render provider values as text, not markup", () => {
  const data = emptyPrivateData("ready");
  data.roster = {
    status: "ready",
    rows: [{
      governor_name: "<script>not markup</script>",
      role: "member",
      town_center_level: 25,
      power: 42,
      kills: 12,
      coordinates: null,
    }],
  };
  const markup = renderToStaticMarkup(createElement(PrivateDataPanels, { activeTab: "roster", data, access: accessState() }));

  assert.match(markup, /&lt;script&gt;not markup&lt;\/script&gt;/);
  assert.doesNotMatch(markup, /<script>not markup<\/script>/);
});

test("private data panels explain when an authenticated query has no rows", () => {
  const data = emptyPrivateData("ready");
  const markup = renderToStaticMarkup(createElement(PrivateDataPanels, { activeTab: "records", data, access: accessState() }));

  assert.match(markup, /No Bear Trap records have been added yet/);
});

test("profile page explains when this account is not linked to a roster entry", () => {
  const data = emptyPrivateData("ready");
  const markup = renderToStaticMarkup(createElement(PrivateDataPanels, { activeTab: "profile", data, access: accessState() }));

  assert.match(markup, /No alliance profile is linked to this account yet/);
});

test("the app requires authorized sign-in before showing the dashboard", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { TWW_CONFIG: undefined };
  try {
    const markup = renderToStaticMarkup(createElement(App));
    assert.match(markup, /Sign-in required/);
    assert.match(markup, /Sign in is required before entering the alliance hub/);
    assert.doesNotMatch(markup, /Alliance roster|Bear Trap calculator|PRIVATE HUB/);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("the access gate requires Discord sign-in without a member-access alternative", () => {
  const access = accessState();
  const gateMarkup = renderToStaticMarkup(createElement(AccessNotice, { access, mode: "gate" }));
  const panelMarkup = renderToStaticMarkup(createElement(PrivateDataPanels, {
    activeTab: "roster",
    data: emptyPrivateData("locked"),
    access,
  }));
  const markup = `${gateMarkup}${panelMarkup}`;

  assert.match(gateMarkup, /Sign in with Discord/);
  assert.doesNotMatch(markup, /Member access|Alliance member password|Unlock private data|use member access/i);
});

test("account badge prefers the verified alliance profile and offers real account actions", () => {
  const markup = renderToStaticMarkup(createElement(ProfileMenu, {
    session: { user: { user_metadata: { full_name: "Discord name" } } },
    role: "admin",
    profile: { status: "ready", rows: [{ governor_name: "Alliance name" }] },
    working: false,
    status: "",
    onProfile: () => {},
    onSignOut: async () => {},
  }));

  assert.match(markup, /aria-label="Account menu for Alliance name"/);
  assert.match(markup, /aria-expanded="false"/);
  assert.match(markup, /Your profile/);
  assert.match(markup, /Sign out/);
  assert.doesNotMatch(markup, /Settings/);
});

test("unlinked account badge falls back to the Discord name", () => {
  const markup = renderToStaticMarkup(createElement(ProfileMenu, {
    session: { user: { user_metadata: { name: "Discord name" } } },
    role: "member",
    profile: { status: "ready", rows: [] },
    working: false,
    status: "",
    onProfile: () => {},
    onSignOut: async () => {},
  }));

  assert.match(markup, /aria-label="Account menu for Discord name"/);
});

test("reuses one Supabase client across repeated initialization", () => {
  const previousWindow = globalThis.window;
  globalThis.window = {
    TWW_CONFIG: {
      supabaseUrl: "https://example.supabase.co",
      supabaseAnonKey: "test-publishable-key",
    },
  };
  try {
    const first = createTwwSupabaseClient();
    const second = createTwwSupabaseClient();

    assert.ok(first);
    assert.strictEqual(second, first);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("missing alliance access RPC gives administrators actionable setup guidance", () => {
  let status = "";
  reportAccessError({ code: "PGRST202", status: 404 }, (message) => { status = message; });

  assert.match(status, /alliance_role.*access migration.*schema cache/i);
});
