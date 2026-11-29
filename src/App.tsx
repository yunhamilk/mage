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

export function App() {
  const route = useRoute();
  const { loaded, error, load, setError } = useStore();
  const [searching, setSearching] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 760);

  useEffect(() => {
    load();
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
        {error && (
          <div className="banner">
            {error}
            <button className="btn ghost sm" onClick={() => (setError(null), load())}>
              Retry
            </button>
          </div>
        )}
        {!loaded ? null : route.name === "page" ? (
          <PageView key={route.id} id={route.id} />
        ) : route.name === "trash" ? (
          <Trash />
        ) : route.name === "settings" ? (
          <Settings query={route.query} />
        ) : (
          <Home />
        )}
      </main>
      {searching && <SearchModal onClose={() => setSearching(false)} />}
    </div>
  );
}
