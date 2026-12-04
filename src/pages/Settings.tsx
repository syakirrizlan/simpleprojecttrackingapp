import { useEffect, useRef, useState } from "react";
import { checkForUpdate, usePwa } from "../lib/pwa";
import { daysAgo } from "../lib/backupReminder";
import { STORAGE_WARN_RATIO } from "../lib/files";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { clearSamples } from "../db/seed";
import { exportBackup, exportCsv, importBackupDetailed } from "../lib/exportData";
import { StatusPill } from "../components/StatusPill";
import { STATUSES } from "../types";

type Msg = { tone: "ok" | "error"; text: string } | null;

export default function Settings() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [confirmImport, setConfirmImport] = useState<File | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!confirmImport) return;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setConfirmImport(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmImport]);
  const info = useLiveQuery(async () => ({
    total: await db.projects.count(),
    samples: await db.projects.filter((p) => p.sample === true).count(),
    lastBackupAt: (await db.meta.get("lastBackupAt"))?.value as string | undefined,
  }));

  const run = async (fn: () => Promise<string>) => {
    try {
      setMsg({ tone: "ok", text: await fn() });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : "Something went wrong." });
    }
  };

  return (
    <>
      <header className="page-head"><h1>Settings</h1></header>

      <section className="panel">
        <h2>Your data</h2>
        <p className="muted">
          Projects and files are saved in this browser only. Export a backup regularly, and before you clear browser data or switch devices. The backup is a .zip with your data and all attached files.
        </p>
        <p className="muted">
          {info ? `${info.total} projects stored. ` : ""}
          Last backup: {info?.lastBackupAt ? new Date(info.lastBackupAt).toLocaleString("en-MY") : "never"}.
        </p>
        <div className="row-gap">
          <button type="button" className="btn" onClick={() => run(async () => { await exportBackup(); return "Backup downloaded (.zip with your data and files)."; })}>Export backup (.zip)</button>
          <button type="button" className="btn ghost" onClick={() => run(async () => { await exportCsv(); return "CSV downloaded."; })}>Export CSV</button>
          <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()}>Import backup…</button>
          <input id="import-file" ref={fileRef} type="file" accept=".zip,application/zip,.json,application/json" hidden
            onChange={(e) => { setConfirmImport(e.target.files?.[0] ?? null); e.target.value = ""; }} />
        </div>
        {confirmImport && (
          <div className="confirm" role="alertdialog" aria-label="Confirm import">
            <p>Importing <b>{confirmImport.name}</b> replaces all {info?.total ?? 0} current projects. Continue?</p>
            <div className="row-gap">
              <button type="button" className="btn danger" onClick={() => { const f = confirmImport; setConfirmImport(null); run(async () => { const r = await importBackupDetailed(f); return `Imported ${r.projects} project${r.projects === 1 ? "" : "s"} and ${r.files} file${r.files === 1 ? "" : "s"}.`; }); }}>Replace my data</button>
              <button ref={confirmRef} type="button" className="btn ghost" onClick={() => setConfirmImport(null)}>Cancel</button>
            </div>
          </div>
        )}
        {msg && <p className={msg.tone === "error" ? "text-danger" : "text-ok"} role="status">{msg.text}</p>}
      </section>

      {!!info?.samples && (
        <section className="panel">
          <h2>Sample data</h2>
          <p className="muted">{info.samples} example projects were added on first launch so you could see the app working.</p>
          <div><button type="button" className="btn ghost" onClick={() => run(async () => { await clearSamples(); return "Sample projects removed."; })}>Remove sample projects</button></div>
        </section>
      )}

      <AboutPanel lastBackupAt={info?.lastBackupAt} />

      <section className="panel">
        <h2>Install on your phone</h2>
        <div className="install-grid">
          <div><b>iPhone (Safari)</b><ol><li>Open <span className="mono">{location.host}</span> in Safari</li><li>Tap Share</li><li>Tap Add to Home Screen</li></ol></div>
          <div><b>Android (Chrome)</b><ol><li>Open <span className="mono">{location.host}</span> in Chrome</li><li>Tap the ⋮ menu</li><li>Tap Install app</li></ol></div>
        </div>
        <p className="muted">The phone keeps its own copy of your data, separate from this browser's, until cloud sync arrives. Move data between them with Export and Import backup.</p>
      </section>

      <section className="panel">
        <h2>Status stages</h2>
        <div className="row-gap">{STATUSES.map((s) => <StatusPill key={s} status={s} />)}</div>
      </section>

      <section className="panel">
        <h2>Cloud sync</h2>
        <p className="muted">Not enabled. Kept in view for a later phase.</p>
      </section>
    </>
  );
}

const fmtBytes = (n: number) => (n < 1024 ** 2 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`);

function AboutPanel({ lastBackupAt }: { lastBackupAt?: string }) {
  const pwa = usePwa();
  const [storage, setStorage] = useState<{ persisted?: boolean; usage?: number; quota?: number }>({});
  const [check, setCheck] = useState("");
  useEffect(() => {
    let alive = true;
    void (async () => {
      const s = navigator.storage;
      const [persisted, est] = await Promise.all([s?.persisted?.().catch(() => undefined), s?.estimate?.().catch(() => undefined)]);
      if (alive) setStorage({ persisted, usage: est?.usage, quota: est?.quota });
    })();
    return () => { alive = false; };
  }, []);

  const onCheck = async () => {
    setCheck("Checking…");
    try {
      const r = await checkForUpdate();
      setCheck(
        r === "updated" ? "A new version is ready. Use Reload at the bottom of the screen."
        : r === "downloading" ? "A new version is still downloading. You'll see Reload when it's ready."
        : r === "latest" ? "You're on the latest version."
        : "Updates are checked automatically on the live site.",
      );
    } catch {
      setCheck("Couldn't reach the server. Check your connection and try again.");
    }
  };
  const built = new Date(__BUILD_DATE__);
  const nearlyFull = !!storage.quota && storage.usage !== undefined && storage.usage / storage.quota > STORAGE_WARN_RATIO;
  const backupAge = daysAgo(lastBackupAt, Date.now());
  const stale = !lastBackupAt || Date.now() - Date.parse(lastBackupAt) > 14 * 864e5;

  return (
    <section className="panel">
      <h2>About this app</h2>
      <dl className="meta">
        <dt>Version</dt><dd className="mono">{__APP_VERSION__} · build {__BUILD_SHA__} · {built.toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" })}</dd>
        <dt>Address</dt><dd className="mono">{location.host}</dd>
        <dt>Storage</dt>
        <dd>{storage.persisted === undefined ? "—" : storage.persisted
          ? <><span className="text-ok">Protected</span> <span className="muted">· the browser won't clear it to free space</span></>
          : <><span className="text-warn">Not protected</span> <span className="muted">· the browser may clear it when space runs low. Installing the app usually fixes this.</span></>}</dd>
        <dt>Used</dt>
        <dd>
          <span className="mono">{storage.usage !== undefined && storage.quota ? `${fmtBytes(storage.usage)} of ${fmtBytes(storage.quota)} available` : "—"}</span>
          {nearlyFull && <span className="text-warn storage-warn">Storage is over {Math.round(STORAGE_WARN_RATIO * 100)}% full. Export a backup, then delete large files you no longer need.</span>}
        </dd>
        <dt>Last backup</dt><dd className={stale ? "text-warn" : undefined}>{backupAge}</dd>
        <dt>Offline</dt><dd>{!pwa.supported ? "Not supported in this browser" : pwa.offlineReady ? <span className="text-ok">Ready</span> : "Ready after the first full load"}</dd>
      </dl>
      <div className="row-gap">
        <button type="button" className="btn ghost" onClick={onCheck}>Check for updates</button>
        {check && <span className="muted" role="status">{check}</span>}
      </div>
    </section>
  );
}
