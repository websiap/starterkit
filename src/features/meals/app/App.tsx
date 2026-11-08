/** @jsxImportSource react */
import { useCallback, useState } from "react";
import { Chat } from "./Chat";
import { Pane } from "./pane/Pane";
import { WorkspaceProvider } from "./workspace";

export function App({ user, isAdmin, onSignOut }: { user: { name: string; email: string }; isAdmin: boolean; onSignOut: () => void }) {
  // On narrow screens the pane is a sheet over the chat.
  const [paneOpen, setPaneOpen] = useState(false);
  const openPane = useCallback(() => setPaneOpen(true), []);

  return (
    <WorkspaceProvider onNavigate={openPane}>
      <div className={`shell ${paneOpen ? "pane-open" : ""}`}>
        <aside className="pane">
          <Pane onClose={() => setPaneOpen(false)} />
        </aside>
        <main className="chat-column">
          <header className="topbar">
            <button className="btn ghost pane-toggle" onClick={openPane} aria-label="Open kitchen">
              ☰ Kitchen
            </button>
            <h1 className="wordmark">
              Meal <em>Helper</em>
            </h1>
            <div className="account">
              <span title={user.email}>{user.name || user.email}</span>
              {isAdmin && <a className="btn ghost small" href="/admin">Admin</a>}
              <button className="btn ghost small" onClick={onSignOut}>
                Sign out
              </button>
            </div>
          </header>
          <Chat />
        </main>
      </div>
    </WorkspaceProvider>
  );
}
