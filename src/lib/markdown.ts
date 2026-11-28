/**
 * Markdown → safe HTML for tech notes (Phase 2b, D2).
 * marked parses GitHub-flavoured Markdown; DOMPurify removes anything that could run script.
 * Loaded lazily with the Notes tab, so it costs nothing until a note is opened.
 */
import { Marked } from "marked";
import DOMPurify from "dompurify";

const marked = new Marked({ gfm: true, breaks: true });

let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  // Links open outside the app and never pass the tracker's address along.
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
      const href = node.getAttribute("href") ?? "";
      // In-page "#" anchors can't resolve (ids are stripped), so only real addresses stay clickable.
      if (!/^(https?:|mailto:)/i.test(href)) node.removeAttribute("href");
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
    // Task-list checkboxes are display only.
    if (node.tagName === "INPUT") {
      if (node.getAttribute("type") !== "checkbox") node.remove();
      else node.setAttribute("disabled", "");
    }
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderMarkdown(src: string): string {
  // Never hand unsanitised HTML to the page: without a working sanitiser, show the text as-is.
  if (!DOMPurify.isSupported) return `<pre>${escapeHtml(src)}</pre>`;
  hook();
  const html = marked.parse(src, { async: false });
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "button", "textarea", "select", "iframe", "object", "embed", "img", "svg", "math"],
    FORBID_ATTR: ["style", "class", "id"],
  });
}
