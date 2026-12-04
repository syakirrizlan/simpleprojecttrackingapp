import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { addAttachments, deleteAttachment, restoreAttachment } from "../db/repo";
import { canPreview, extOf, fileKind, formatBytes, imageSrc, MAX_FILE_BYTES, STORAGE_WARN_RATIO, type FileKind } from "../lib/files";
import type { Attachment } from "../types";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

const KIND_LABEL: Record<FileKind, string> = { image: "IMG", pdf: "PDF", sheet: "XLS", doc: "DOC", cad: "CAD", archive: "ZIP", text: "TXT", other: "FILE" };

/** Image source for a stored blob, typed from the file name (see imageSrc), released on change or unmount. */
function useImageSrc(blob: Blob | undefined, name: string): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let alive = true;
    let made: { url: string; revoke: boolean } | undefined;
    setUrl(undefined);
    if (blob) void imageSrc(blob, name).then((src) => {
      if (!alive) { if (src?.revoke) URL.revokeObjectURL(src.url); return; }
      made = src;
      setUrl(src?.url);
    });
    return () => { alive = false; if (made?.revoke) URL.revokeObjectURL(made.url); };
  }, [blob, name]);
  return url;
}

/** Always a download: the bytes are re-typed as octet-stream so no file is ever opened from the app's address. */
function downloadFile(a: Attachment) {
  const url = URL.createObjectURL(new Blob([a.blob], { type: "application/octet-stream" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: a.name, rel: "noopener" });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** PDFs open in the browser's PDF viewer, from a blob explicitly typed application/pdf. */
function openPdf(a: Attachment) {
  // Browsers without a PDF viewer (e.g. Chrome on Android) would save it under a random name: download it properly instead.
  if (navigator.pdfViewerEnabled === false) return downloadFile(a);
  const url = URL.createObjectURL(new Blob([a.blob], { type: "application/pdf" }));
  // Not "noopener": with it, window.open returns null even on success. Cut the link back to the app instead.
  const w = window.open(url, "_blank");
  if (w) w.opener = null;
  else downloadFile(a); // popup blocked
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const fmtAdded = (t: number) => new Date(t).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" });

export default function FilesTab({ projectId }: { projectId: number }) {
  const toast = useToast();
  const files = useLiveQuery(() => db.attachments.where("projectId").equals(projectId).toArray().then((a) => a.sort((x, y) => y.createdAt - x.createdAt)), [projectId]);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<number>(0);
  const busyRef = useRef(false);
  const queue = useRef<File[]>([]);
  const [viewing, setViewing] = useState<Attachment | null>(null);
  const [nearlyFull, setNearlyFull] = useState(false);

  const checkStorage = async () => {
    try {
      const est = await navigator.storage?.estimate?.();
      setNearlyFull(!!est?.quota && (est.usage ?? 0) / est.quota > STORAGE_WARN_RATIO);
    } catch { /* not available */ }
  };
  useEffect(() => { void checkStorage(); }, []);

  const add = async (list: FileList | File[] | null) => {
    const chosen = Array.from(list ?? []);
    if (!chosen.length) return;
    // Files dropped while a batch is saving are queued, never lost.
    if (busyRef.current) {
      queue.current.push(...chosen);
      toast.show(`${chosen.length} more file${chosen.length > 1 ? "s" : ""} will be added next`);
      return;
    }
    busyRef.current = true;
    setBusy(chosen.length);
    try {
      const r = await addAttachments(projectId, chosen);
      const skipped = r.rejected.map((x) => `${x.name} (${x.reason})`).join(", ");
      if (r.added) toast.show(`Added ${r.added} file${r.added > 1 ? "s" : ""}${skipped ? `. Skipped ${skipped}` : ""}`);
      else if (skipped) toast.show(`Nothing added. Skipped ${skipped}`, { tone: "error" });
      void checkStorage();
    } catch (e) {
      toast.error(e);
    } finally {
      busyRef.current = false;
      setBusy(0);
      if (input.current) input.current.value = "";
      const next = queue.current.splice(0);
      if (next.length) void add(next);
    }
  };

  const remove = async (a: Attachment) => {
    try {
      const removed = await deleteAttachment(a.id!);
      if (removed) toast.show(`Deleted "${removed.name}"`, { undo: () => restoreAttachment(removed) });
      void checkStorage();
    } catch (e) {
      toast.error(e);
    }
  };

  if (!files) return null;
  const total = files.reduce((n, f) => n + f.size, 0);

  return (
    <div className="files">
      <div
        className={`drop${over ? " is-over" : ""}${busy ? " is-busy" : ""}`}
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
        onDrop={(e) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files); }}
      >
        {/* The button stays mounted while saving so keyboard focus isn't lost. */}
        <b role="status">{busy ? `Saving ${busy} file${busy > 1 ? "s" : ""}…` : "Drop drawings, datasheets, photos or PDFs here"}</b>
        <span>or <button id="choose-files" type="button" className="btn ghost sm" onClick={() => input.current?.click()} aria-disabled={busy > 0 || undefined}>Choose files</button></span>
        <small>Up to {formatBytes(MAX_FILE_BYTES)} each · stored on this device</small>
        <input id="file-input" ref={input} type="file" multiple hidden onChange={(e) => void add(e.target.files)} />
      </div>

      {nearlyFull && (
        <p className="files-warn" role="status">This device's storage for the app is over {Math.round(STORAGE_WARN_RATIO * 100)}% full. Export a backup, then delete large files you no longer need.</p>
      )}

      {files.length === 0 ? (
        <p className="muted">No files yet.</p>
      ) : (
        <>
          <p className="muted files-total">{files.length} file{files.length > 1 ? "s" : ""} · {formatBytes(total)}</p>
          <ul className="file-grid">
            {files.map((f) => <FileCard key={f.id} f={f} onView={() => (fileKind(f.name, f.type) === "pdf" ? openPdf(f) : setViewing(f))} onDelete={() => remove(f)} />)}
          </ul>
        </>
      )}

      {viewing && <Lightbox f={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function FileCard({ f, onView, onDelete }: { f: Attachment; onView: () => void; onDelete: () => void }) {
  const kind = fileKind(f.name, f.type);
  const preview = canPreview(f.name, f.type);
  // No stored thumbnail (e.g. SVG, which can't be drawn to a canvas): small images are shown as they are.
  // Safe either way, because an <img> never runs scripts.
  // Stored thumbnails were drawn by the app (canvas → WebP), so they are named as such.
  const thumbUrl = useImageSrc(f.thumb ?? (kind === "image" && preview && f.size <= 2 * 1024 * 1024 ? f.blob : undefined), f.thumb ? "thumb.webp" : f.name);
  return (
    <li className="file-card">
      <button type="button" className={`file-thumb k-${kind}`} onClick={preview ? onView : () => downloadFile(f)}
        aria-label={preview ? `View ${f.name}` : `Download ${f.name}`}>
        {thumbUrl ? <img src={thumbUrl} alt="" /> : <span>{extOf(f.name).toUpperCase().slice(0, 4) || KIND_LABEL[kind]}</span>}
      </button>
      <div className="file-meta">
        <b title={f.name}>{f.name}</b>
        <small>{formatBytes(f.size)} · {fmtAdded(f.createdAt)}</small>
        <div className="file-actions">
          {preview && <button type="button" className="text-btn" onClick={onView}>{kind === "pdf" ? "Open" : "View"}</button>}
          <button type="button" className="text-btn" onClick={() => downloadFile(f)}>Download</button>
          <button type="button" className="icon-btn" aria-label={`Delete ${f.name}`} onClick={onDelete}>×</button>
        </div>
      </div>
    </li>
  );
}

function Lightbox({ f, onClose }: { f: Attachment; onClose: () => void }) {
  const url = useImageSrc(f.blob, f.name);
  return (
    <Modal variant="dialog" label={f.name} onClose={onClose} initialFocus="[data-close]">
      <div className="lightbox">
        <div className="lightbox-bar">
          <b>{f.name}</b>
          <span className="muted mono">{formatBytes(f.size)}</span>
          <button type="button" className="text-btn" onClick={() => downloadFile(f)}>Download</button>
          <button type="button" className="icon-btn" data-close aria-label="Close" onClick={onClose}>×</button>
        </div>
        {url && <img src={url} alt={f.name} />}
      </div>
    </Modal>
  );
}
