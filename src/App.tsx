import { useEffect, useRef, useState } from "react";
import { Calculator } from "./components/Calculator";
import { AccessNotice, PrivateDataPanels, usePrivateAccess } from "./components/PrivateAccess";
import { ProfileMenu } from "./components/ProfileMenu";
import type { TabName } from "./types";

const tabs: { name: TabName; label: string }[] = [
  { name: "profile", label: "Profile" },
  { name: "calculator", label: "Calculator" },
  { name: "roster", label: "Roster" },
  { name: "hive", label: "Hive map" },
  { name: "schedule", label: "Schedule" },
  { name: "records", label: "Records" },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabName>("profile");
  const access = usePrivateAccess();
  const hadAccess = useRef(false);

  useEffect(() => {
    if (access.role) hadAccess.current = true;
    else if (access.accessResolved && hadAccess.current) {
      hadAccess.current = false;
      document.getElementById("auth-title")?.focus();
    }
  }, [access.role, access.accessResolved]);

  if (!access.role) return <AccessNotice access={access} mode="gate" />;

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="#main" aria-label="The Wicked Wounded, skip to content">
            <span className="brand-mark" aria-hidden="true">W</span>
            <span>
              <strong>THE WICKED WOUNDED</strong>
              <small>ALLIANCE HUB <span>·</span> KINGDOM 2406</small>
            </span>
          </a>
          <div className="header-actions">
            <span className="header-status"><span aria-hidden="true" /> PRIVATE HUB</span>
            <ProfileMenu
              session={access.session}
              role={access.role}
              profile={access.data.profile}
              working={access.working}
              status={access.status}
              onProfile={() => {
                setActiveTab("profile");
                requestAnimationFrame(() => document.getElementById("profile-title")?.focus());
              }}
              onSignOut={access.signOut}
            />
          </div>
        </div>
        <nav className="tabs nav-shell" aria-label="Alliance sections">
          {tabs.map((tab) => (
            <button
              key={tab.name}
              className={`tab${activeTab === tab.name ? " active" : ""}`}
              type="button"
              aria-pressed={activeTab === tab.name}
              onClick={() => setActiveTab(tab.name)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="container" id="main">
        <PrivateDataPanels activeTab={activeTab} data={access.data} access={access} />
        <Calculator active={activeTab === "calculator"} />
      </main>
      <footer className="footer"><span>[TWW] THE WICKED WOUNDED</span><span>BETTER TOGETHER.</span></footer>
    </>
  );
}
