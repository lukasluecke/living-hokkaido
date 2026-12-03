"use client";
// Curator sign-in for the contributor page (issue 152). The paid provider
// routes (AI draft, source research, voice memories) need a curator session;
// without one they answer with the offline mock. The password is checked on
// the server, which sets an HttpOnly cookie.
import { type FormEvent, useEffect, useState } from "react";

type Access = "open" | "locked" | "off";

export default function CuratorSignIn({
  onChange,
}: {
  onChange?: (access: Access) => void;
}) {
  const [access, setAccess] = useState<Access | null>(null);
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const update = (a: Access) => {
    setAccess(a);
    onChange?.(a);
  };

  useEffect(() => {
    fetch("/api/curator")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { access?: Access } | null) => j?.access && update(j.access))
      .catch(() => setAccess(null));
    // biome-ignore lint/correctness/useExhaustiveDependencies: runs once on mount.
  }, []);

  async function signIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/curator/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        setPassword("");
        update("open");
      } else setMessage(j.error ?? `Sign-in failed (HTTP ${res.status}).`);
    } catch {
      setMessage("The server did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await fetch("/api/curator", { method: "DELETE" }).catch(() => null);
    update("locked");
  }

  if (!access) return null;
  return (
    <section className="contribution" aria-labelledby="curator-sign-in">
      <div>
        <p className="eyebrow">CURATOR SIGN-IN</p>
        <h2 id="curator-sign-in">
          {access === "open" ? "Signed in as curator." : "Sign in as curator."}
        </h2>
        {access === "off" && (
          <p className="notice">
            Curator tools are shut on this server: no curator password is set.
            AI drafts, source research and voice memories use the offline mock.
          </p>
        )}
        {access === "locked" && (
          <form onSubmit={signIn}>
            <p className="small">
              AI drafts, source research and voice memories call paid services.
              Without a sign-in they use the offline mock.
            </p>
            <label>
              Curator password
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <div className="actions">
              <button type="submit" disabled={busy || !password}>
                Sign in
              </button>
            </div>
            {message && (
              <p className="small" role="alert">
                {message}
              </p>
            )}
          </form>
        )}
        {access === "open" && (
          <div className="actions">
            <button type="button" className="secondary" onClick={signOut}>
              Sign out
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
