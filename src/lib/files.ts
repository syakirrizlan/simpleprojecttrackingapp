/** File rules and helpers for attachments (Phase 2d). */

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Warn when the browser's storage for this site is fuller than this. */
export const STORAGE_WARN_RATIO = 0.8;

export type FileKind = "image" | "pdf" | "sheet" | "doc" | "cad" | "archive" | "text" | "other";

const EXT: Record<string, FileKind> = {
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", bmp: "image", avif: "image", heic: "image", svg: "image",
  pdf: "pdf",
  xls: "sheet", xlsx: "sheet", csv: "sheet", ods: "sheet",
  doc: "doc", docx: "doc", odt: "doc", rtf: "doc", ppt: "doc", pptx: "doc",
  dwg: "cad", dxf: "cad", step: "cad", stp: "cad", iges: "cad", igs: "cad",
  zip: "archive", "7z": "archive", rar: "archive", gz: "archive", tar: "archive",
  txt: "text", md: "text", log: "text", json: "text", xml: "text", ini: "text", conf: "text", cfg: "text", yaml: "text", yml: "text",
};

/** Display types for images, chosen by extension: the type stored with a file is never trusted for rendering. */
export const IMAGE_MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif", svg: "image/svg+xml",
};

/**
 * Where an image is drawn from. Raster images: a blob URL re-typed from the extension, so even
 * "Open image in new tab" can only ever show an image. SVG: a data: URL, which browsers refuse to
 * open as a page, and which an <img> renders without running its scripts.
 */
export async function imageSrc(blob: Blob, name: string): Promise<{ url: string; revoke: boolean } | undefined> {
  const ext = extOf(name);
  const mime = IMAGE_MIME[ext];
  if (!mime) return undefined;
  if (ext === "svg") {
    const b64 = btoa(Array.from(new Uint8Array(await blob.arrayBuffer()), (c) => String.fromCharCode(c)).join(""));
    return { url: `data:image/svg+xml;base64,${b64}`, revoke: false };
  }
  return { url: URL.createObjectURL(new Blob([blob], { type: mime })), revoke: true };
}

/** Normalise a file type: canonical for known image/PDF extensions, otherwise a plain "type/subtype" or nothing. */
export function safeMime(name: string, type: string): string {
  const ext = extOf(name);
  if (IMAGE_MIME[ext]) return IMAGE_MIME[ext];
  if (ext === "pdf") return "application/pdf";
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(type) && type.length <= 100 ? type : "";
}

/** Shorten a file name to `max` characters, keeping its extension. */
export function clampName(name: string, max = 200): string {
  const n = name.trim() || "file";
  if (n.length <= max) return n;
  const ext = extOf(n);
  if (!ext || ext.length + 2 > max) return n.slice(0, max);
  return `${n.slice(0, max - ext.length - 1)}.${ext}`;
}

export const extOf = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? "").toLowerCase();

export function fileKind(name: string, type: string): FileKind {
  const byExt = EXT[extOf(name)];
  if (byExt) return byExt;
  if (type.startsWith("image/")) return "image";
  if (type === "application/pdf") return "pdf";
  if (type.startsWith("text/")) return "text";
  return "other";
}

/**
 * What the app may display in place (D4 safety rule):
 * - raster images in an <img> (SVG too: an <img> never runs scripts),
 * - PDFs in the browser's PDF viewer, from a blob typed application/pdf.
 * Everything else is only ever downloaded, never opened from this site's address,
 * so an attached .html or .svg can't run script with access to the app's data.
 */
export const canPreview = (name: string, type: string) => {
  const k = fileKind(name, type);
  return k === "image" ? extOf(name) !== "heic" : k === "pdf";
};

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1).replace(/\.0$/, "")} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/** Name safe for a path inside a .zip (no folders, no odd characters), keeping the extension. */
export function zipSafeName(name: string): string {
  const cleaned = name.normalize("NFKC").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/^\.+/, "").trim();
  return (cleaned || "file").slice(-120);
}

/** Small preview for images; undefined when the browser can't decode the file (e.g. HEIC in Chrome). */
export async function makeThumb(blob: Blob, max = 320): Promise<Blob | undefined> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return undefined;
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    return await new Promise<Blob | undefined>((res) => canvas.toBlob((b) => res(b ?? undefined), "image/webp", 0.8));
  } catch {
    return undefined;
  }
}
