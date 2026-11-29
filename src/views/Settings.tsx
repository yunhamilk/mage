import { useEffect, useState } from "react";
import { google, type GoogleCalendar, type GoogleStatus } from "../lib/api.ts";
import { refreshGoogle } from "../components/useGoogle.ts";
import { setThemePref, useThemePref, type ThemePref } from "../components/theme.ts";

export function Settings({ query }: { query: URLSearchParams }) {
  const pref = useThemePref();
  return (
    <div className="simple-page">
      <h1>Settings</h1>

      <section className="settings-section">
        <h2>Appearance</h2>
        <div className="segmented">
          {(["system", "light", "dark"] as ThemePref[]).map((t) => (
            <button key={t} className={pref === t ? "active" : ""} onClick={() => setThemePref(t)}>
              {t === "system" ? "Match system" : t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </section>

      <GoogleSettings result={query.get("google")} />
    </div>
  );
}

function GoogleSettings({ result }: { result: string | null }) {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [cals, setCals] = useState<GoogleCalendar[] | null>(null);
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    refreshGoogle();
    const s = await google.status();
    setStatus(s);
    setClientId(s.clientId);
    if (s.connected) google.calendars().then(setCals).catch(() => setCals(null));
  };
  useEffect(() => {
    load().catch(() => {});
  }, []);

  if (!status) return null;

  const toggleCal = async (id: string) => {
    if (!cals) return;
    const next = cals.map((c) => (c.id === id ? { ...c, selected: !c.selected } : c));
    setCals(next);
    await google.setCalendars(next.filter((c) => c.selected).map((c) => c.id));
    refreshGoogle();
  };

  return (
    <section className="settings-section">
      <h2>Google Calendar</h2>
      {result && result !== "connected" && (
        <p className="notice error">Google didn't finish connecting: {result}</p>
      )}
      {result === "connected" && status.connected && <p className="notice ok">Connected!</p>}

      {status.connected ? (
        <>
          <p>
            Connected as <strong>{status.email}</strong>. Events show on Home and in calendar views.
          </p>
          {cals && (
            <>
              <h3>Calendars to show</h3>
              <ul className="cal-list">
                {cals.map((c) => (
                  <li key={c.id}>
                    <label className="row-toggle">
                      <input type="checkbox" checked={c.selected} onChange={() => toggleCal(c.id)} />
                      <span className="cal-dot" style={{ background: c.color }} />
                      {c.name}
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          <button
            className="btn"
            onClick={async () => {
              await google.disconnect();
              await load();
            }}
          >
            Disconnect
          </button>
        </>
      ) : (
        <>
          <p>
            To show your Google Calendar here, make your own free Google "OAuth client" (about 5
            minutes, one time). Your events stay between your computer and Google.
          </p>
          <ol className="steps">
            <li>
              Go to{" "}
              <a className="link" href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">
                Google Cloud Console
              </a>{" "}
              and create a project (any name, like "Notebook").
            </li>
            <li>
              Turn on the{" "}
              <a
                className="link"
                href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com"
                target="_blank"
                rel="noreferrer"
              >
                Google Calendar API
              </a>{" "}
              for that project.
            </li>
            <li>
              Open{" "}
              <a className="link" href="https://console.cloud.google.com/auth/branding" target="_blank" rel="noreferrer">
                Google Auth Platform
              </a>
              , click Get started, choose <em>External</em>, and fill in the app name and your email.
              Under <em>Audience</em>, add yourself as a test user, then click <em>Publish app</em> so you
              don't have to reconnect every week.
            </li>
            <li>
              Under{" "}
              <a className="link" href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">
                Clients
              </a>
              , create a client of type <em>Web application</em>. Add this as an{" "}
              <em>Authorized redirect URI</em>:
              <code className="copy">{status.redirectUri}</code>
            </li>
            <li>Copy the Client ID and Client secret into the boxes below.</li>
          </ol>
          <div className="form">
            <label>
              Client ID
              <input className="input" value={clientId} onChange={(e) => setClientId(e.target.value)} />
            </label>
            <label>
              Client secret
              <input
                className="input"
                type="password"
                value={secret}
                placeholder={status.configured ? "Saved. Leave blank to keep it." : ""}
                onChange={(e) => setSecret(e.target.value)}
              />
            </label>
            <div className="form-actions">
              <button
                className="btn primary"
                disabled={saving || !clientId.trim() || (!status.configured && !secret.trim())}
                onClick={async () => {
                  setSaving(true);
                  await google.saveConfig(clientId, secret);
                  window.location.href = "/api/google/auth";
                }}
              >
                Save and connect
              </button>
            </div>
            <p className="muted small">
              When Google says "Google hasn't verified this app", that's expected for an app only you
              use. Click <em>Advanced</em>, then <em>Go to (your app name)</em>.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
