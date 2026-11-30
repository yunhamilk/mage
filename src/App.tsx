import { useEffect, useState } from "react";
import { PanelLeft } from "lucide-react";
import { useStore } from "./store.ts";
import { useRoute } from "./lib/router.ts";
import { Sidebar } from "./components/Sidebar.tsx";
import { SearchModal } from "./components/SearchModal.tsx";
import { PageView } from "./views/PageView.tsx";
import { Home } from "./views/Home.tsx";
import { Trash } from "./views/Trash.tsx";
import { Settings } from "./views/Settings.tsx";
import { GraphView } from "./views/GraphView.tsx";
import { AllPages } from "./views/AllPages.tsx";
import { StartScreen } from "./views/StartScreen.tsx";
import { BackupReminder } from "./components/BackupReminder.tsx";
import { start, type StartState } from "./engine/workspace.ts";
import { Toasts } from "./components/Toasts.tsx";
import { startScheduler } from "./components/scheduler.ts";
import { startSync } from "./components/syncRunner.ts";
import { MoveToDialog } from "./components/MoveToDialog.tsx";

/** Opens the notebook first (or asks where to keep it), then shows the app. */
export function App() {
  const [state, setState] = useState<StartState | { status: "loading" } | { status: "failed"; message: string }>({
    status: "loading",
  });
  useEffect(() => {
    start()
      .then(setState)
      .catch((e: unknown) => setState({ status: "failed", message: e instanceof Error ? e.message : String(e) }));
  }, []);
  if (state.status === "loading") return null;
  if (state.status === "ready") return <Workspace />;
  if (state.status === "failed")
    return (
      <div className="start">
        <div className="start-card">
          <h1>Couldn't open your notebook</h1>
          <p>{state.message}</p>
        </div>
      </div>
    );
  return <StartScreen state={state} onReady={() => setState({ status: "ready" })} />;
}

function Workspace() {
  const route = useRoute();
  const { loaded, error, load, setError } = useStore();
  const [searching, setSearching] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 760);

  useEffect(() => {
    load();
    startScheduler();
    startSync();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching((s) => !s);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setSidebarOpen((s) => !s);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Going to another page closes search, and on narrow screens the sidebar too.
  useEffect(() => {
    setSearching(false);
    if (window.innerWidth <= 760) setSidebarOpen(false);
  }, [route.name, route.name === "page" ? route.id : ""]);

  return (
    <div className={`app ${sidebarOpen ? "" : "sidebar-closed"}`}>
      {sidebarOpen && <Sidebar route={route} onSearch={() => setSearching(true)} />}
      <main className="main">
        <button
          className="icon-btn sidebar-toggle"
          onClick={() => setSidebarOpen((s) => !s)}
          aria-label="Toggle sidebar"
          title="Toggle sidebar (⌘\)"
        >
          <PanelLeft size={18} />
        </button>
        <BackupReminder />
        {error && (
          <div className="banner">
            {error}
            <button className="btn ghost sm" onClick={() => setError(null)}>
              Dismiss
            </button>
          </div>
        )}
        {!loaded ? null : route.name === "page" ? (
          <PageView key={route.id} id={route.id} />
        ) : route.name === "trash" ? (
          <Trash />
        ) : route.name === "settings" ? (
          <Settings />
        ) : route.name === "all" ? (
          <AllPages />
        ) : route.name === "graph" ? (
          <GraphView key={route.focus ?? ""} focus={route.focus} />
        ) : (
          <Home />
        )}
      </main>
      {searching && <SearchModal onClose={() => setSearching(false)} />}
      <Toasts />
      <MoveToDialog />
    </div>
  );
}
