import { PROJECT_TYPES, STATUSES, type ProjectDraft } from "../types";

export const LIMITS = { noteBody: 200_000, title: 120, code: 32, text: 200, description: 4000, note: 8000, tag: 40, tags: 30, links: 20 } as const;

/** Field key → message. Link errors use keys "link0", "link1", … */
export type FieldErrors = Record<string, string>;

/** Thrown by repo functions when input is invalid; the form shows `errors` next to fields. */
export class ValidationError extends Error {
  constructor(public errors: FieldErrors) {
    super(Object.values(errors)[0] ?? "Some fields are invalid.");
    this.name = "ValidationError";
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isIsoDate = (s: string) => s === "" || (ISO_DATE.test(s) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime()));
export const isHttpUrl = (s: string) => /^https?:\/\/[^\s]+$/i.test(s);

/** Trim, de-duplicate (case-insensitive) and drop empty tags. */
export function normaliseTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.replace(/,/g, " ").trim().replace(/\s+/g, " ");
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

/** Clean a draft (trim strings, drop blank link rows, fill missing link labels). */
export function normaliseDraft(d: ProjectDraft): ProjectDraft {
  return {
    ...d,
    code: d.code.trim().toUpperCase(),
    title: d.title.trim(),
    description: d.description.trim(),
    client: d.client.trim(),
    site: d.site.trim(),
    techTags: normaliseTags(d.techTags),
    links: d.links
      .map((l) => ({ label: l.label.trim(), url: l.url.trim() }))
      .filter((l) => l.label || l.url)
      .map((l) => ({ ...l, label: l.label || l.url.replace(/^https?:\/\//i, "").slice(0, 40) })),
  };
}

/**
 * Validate a normalised draft. `codeTaken` reports whether a code belongs to a different project.
 * Returns an empty object when valid.
 */
export function validateProject(d: ProjectDraft, codeTaken: (code: string) => boolean): FieldErrors {
  const e: FieldErrors = {};
  if (!d.title) e.title = "Give the project a title.";
  else if (d.title.length > LIMITS.title) e.title = `Keep the title under ${LIMITS.title} characters.`;

  if (!/^[A-Z0-9][A-Z0-9-]{1,}$/.test(d.code) || d.code.length > LIMITS.code) e.code = "Use letters, numbers and dashes (at least 2 characters).";
  else if (codeTaken(d.code)) e.code = `${d.code} is already used by another project.`;

  if (!PROJECT_TYPES.includes(d.type)) e.type = "Pick a project type.";
  if (!STATUSES.includes(d.status)) e.status = "Pick a status.";
  if (d.client.length > LIMITS.text) e.client = `Keep the client under ${LIMITS.text} characters.`;
  if (d.site.length > LIMITS.text) e.site = `Keep the site under ${LIMITS.text} characters.`;
  if (d.description.length > LIMITS.description) e.description = `Keep the description under ${LIMITS.description} characters.`;

  if (d.techTags.length > LIMITS.tags) e.techTags = `Use at most ${LIMITS.tags} tags.`;
  else if (d.techTags.some((t) => t.length > LIMITS.tag)) e.techTags = `Keep each tag under ${LIMITS.tag} characters.`;

  if (!isIsoDate(d.startDate)) e.startDate = "Enter a valid date.";
  if (!isIsoDate(d.dueDate)) e.dueDate = "Enter a valid date.";
  else if (d.startDate && d.dueDate && d.dueDate < d.startDate) e.dueDate = "Due date is before the start date.";

  if (d.links.length > LIMITS.links) e.links = `Use at most ${LIMITS.links} links.`;
  d.links.forEach((l, i) => {
    if (!isHttpUrl(l.url)) e[`link${i}`] = "URL must start with http:// or https://";
    else if (l.label.length > LIMITS.text) e[`link${i}`] = "Keep the label shorter.";
  });
  return e;
}

export function validateMilestone(title: string, dueDate: string): FieldErrors {
  const e: FieldErrors = {};
  if (!title.trim()) e.title = "Give the milestone a title.";
  else if (title.trim().length > LIMITS.title) e.title = `Keep the title under ${LIMITS.title} characters.`;
  if (!isIsoDate(dueDate)) e.dueDate = "Enter a valid date.";
  return e;
}

export function validateLog(note: string, date: string): FieldErrors {
  const e: FieldErrors = {};
  if (!note.trim()) e.note = "Write a note first.";
  else if (note.length > LIMITS.note) e.note = `Keep the note under ${LIMITS.note} characters.`;
  if (!date || !isIsoDate(date)) e.date = "Pick a date.";
  return e;
}

export function validateTask(title: string): FieldErrors {
  const t = title.trim();
  if (!t) return { title: "Give the task a title." };
  if (t.length > LIMITS.title) return { title: `Keep the task under ${LIMITS.title} characters.` };
  return {};
}

export function validateNote(title: string, body: string): FieldErrors {
  const e: FieldErrors = {};
  if (!title.trim()) e.title = "Give the note a title.";
  else if (title.trim().length > LIMITS.title) e.title = `Keep the title under ${LIMITS.title} characters.`;
  if (body.length > LIMITS.noteBody) e.body = "This note is too long. Split it into two notes.";
  return e;
}
