import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { db } from "../db/db";
import { allTechTags, createProject, updateProject } from "../db/repo";
import { nextProjectCode } from "../lib/projectCode";
import { ValidationError, type FieldErrors } from "../lib/validate";
import { PROJECT_TYPES, PROJECT_TYPE_DEFAULT, STATUSES, STATUS_LABEL, type Project, type ProjectDraft } from "../types";
import { Modal } from "./Modal";
import { TagInput } from "./TagInput";
import { useToast } from "./Toast";

interface Api { openNew: () => void; openEdit: (p: Project) => void }
const Ctx = createContext<Api | null>(null);

export function useProjectForm(): Api {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useProjectForm must be used inside ProjectFormProvider");
  return ctx;
}

type Open = { mode: "new"; draft: ProjectDraft; tags: string[] } | { mode: "edit"; id: number; draft: ProjectDraft; tags: string[] };

const toDraft = (p: Project): ProjectDraft => ({
  code: p.code, title: p.title, description: p.description, client: p.client, type: p.type, status: p.status,
  techTags: [...p.techTags], site: p.site, links: p.links.map((l) => ({ ...l })), startDate: p.startDate, dueDate: p.dueDate,
});

/** Hosts the single project drawer; any page can open it with useProjectForm(). */
export function ProjectFormProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const toast = useToast();

  const openNew = useCallback(() => {
    void (async () => {
      try {
        const [codes, tags] = await Promise.all([db.projects.orderBy("code").keys(), allTechTags()]);
        const draft: ProjectDraft = {
          code: nextProjectCode(codes as string[], new Date().getFullYear()), title: "", description: "", client: "",
          type: PROJECT_TYPE_DEFAULT, status: "lead", techTags: [], site: "", links: [], startDate: "", dueDate: "",
        };
        setOpen({ mode: "new", draft, tags });
      } catch (e) { toast.error(e); }
    })();
  }, [toast]);

  const openEdit = useCallback((p: Project) => {
    void allTechTags().then((tags) => setOpen({ mode: "edit", id: p.id!, draft: toDraft(p), tags }), toast.error);
  }, [toast]);

  return (
    <Ctx.Provider value={{ openNew, openEdit }}>
      {children}
      {open && <ProjectDrawer open={open} onClose={() => setOpen(null)} />}
    </Ctx.Provider>
  );
}

function ProjectDrawer({ open, onClose }: { open: Open; onClose: () => void }) {
  const [d, setD] = useState<ProjectDraft>(open.draft);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();
  const set = <K extends keyof ProjectDraft>(k: K, v: ProjectDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const err = (k: string) => (errors[k] ? <span className="field-error" id={`err-${k}`}>{errors[k]}</span> : null);
  const inv = (k: string) => (errors[k] ? { "aria-invalid": true as const, "aria-describedby": `err-${k}` } : {});
  const title = open.mode === "new" ? "New project" : "Edit project";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Drop blank link rows here so error keys (link0, link1…) match the rows on screen.
    const draft = { ...d, links: d.links.filter((l) => l.label.trim() || l.url.trim()) };
    setD(draft);
    setSaving(true);
    try {
      if (open.mode === "new") {
        const id = await createProject(draft);
        onClose();
        navigate(`/projects/${id}`);
        toast.show(`Created ${draft.code.trim().toUpperCase()}`);
      } else {
        await updateProject(open.id, draft);
        onClose();
        toast.show("Changes saved");
      }
    } catch (ex) {
      if (ex instanceof ValidationError) {
        setErrors(ex.errors);
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.drawer [aria-invalid="true"]')?.focus());
      } else toast.error(ex);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal variant="drawer" label={title} onClose={onClose} initialFocus="#pf-title">
      <form className="drawer-form" onSubmit={submit} noValidate>
        <header className="drawer-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <div className="drawer-body">
          <div className="field">
            <label htmlFor="pf-title">Title *</label>
            <input id="pf-title" className="input" value={d.title} maxLength={120} placeholder="e.g. Chiller plant monitoring" onChange={(e) => set("title", e.target.value)} {...inv("title")} />
            {err("title")}
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="pf-code">Code</label>
              <input id="pf-code" className="input mono" value={d.code} onChange={(e) => set("code", e.target.value)} {...inv("code")} />
              {err("code") ?? <span className="field-hint">Auto-filled, editable</span>}
            </div>
            <div className="field">
              <label htmlFor="pf-client">Client</label>
              <input id="pf-client" className="input" value={d.client} onChange={(e) => set("client", e.target.value)} {...inv("client")} />
              {err("client")}
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="pf-type">Type</label>
              <select id="pf-type" className="input" value={d.type} onChange={(e) => set("type", e.target.value as ProjectDraft["type"])}>
                {PROJECT_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pf-status">Status</label>
              <select id="pf-status" className="input" value={d.status} onChange={(e) => set("status", e.target.value as ProjectDraft["status"])}>
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="pf-tags">Tech tags</label>
            <TagInput id="pf-tags" value={d.techTags} onChange={(v) => set("techTags", v)} suggestions={open.tags} invalid={!!errors.techTags} describedBy={errors.techTags ? "err-techTags" : "hint-techTags"} />
            {err("techTags") ?? <span className="field-hint" id="hint-techTags">Enter or comma to add. Suggestions come from your other projects.</span>}
          </div>
          <div className="field">
            <label htmlFor="pf-site">Site</label>
            <input id="pf-site" className="input" value={d.site} placeholder="e.g. Example plant, Line 3" onChange={(e) => set("site", e.target.value)} {...inv("site")} />
            {err("site")}
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="pf-start">Start</label>
              <input id="pf-start" type="date" className="input" value={d.startDate} onChange={(e) => set("startDate", e.target.value)} {...inv("startDate")} />
              {err("startDate")}
            </div>
            <div className="field">
              <label htmlFor="pf-due">Due</label>
              <input id="pf-due" type="date" className="input" value={d.dueDate} onChange={(e) => set("dueDate", e.target.value)} {...inv("dueDate")} />
              {err("dueDate")}
            </div>
          </div>
          <fieldset className="field">
            <legend>Links</legend>
            {d.links.map((l, i) => (
              <div key={i} className="link-row-wrap">
                <div className="link-row">
                  <input className="input" aria-label={`Link ${i + 1} label`} placeholder="Label" value={l.label}
                    onChange={(e) => set("links", d.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                  <input className="input" aria-label={`Link ${i + 1} URL`} placeholder="https://…" value={l.url} {...inv(`link${i}`)}
                    onChange={(e) => set("links", d.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                  <button type="button" className="icon-btn" aria-label={`Remove link ${i + 1}`} onClick={() => set("links", d.links.filter((_, j) => j !== i))}>×</button>
                </div>
                {err(`link${i}`)}
              </div>
            ))}
            {err("links")}
            <button type="button" className="btn ghost sm" onClick={() => set("links", [...d.links, { label: "", url: "" }])}>+ Add link</button>
          </fieldset>
          <div className="field">
            <label htmlFor="pf-desc">Description</label>
            <textarea id="pf-desc" className="input textarea" rows={4} value={d.description} onChange={(e) => set("description", e.target.value)} {...inv("description")} />
            {err("description")}
          </div>
        </div>
        <footer className="drawer-foot">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn" disabled={saving}>{open.mode === "new" ? "Create project" : "Save changes"}</button>
        </footer>
      </form>
    </Modal>
  );
}
