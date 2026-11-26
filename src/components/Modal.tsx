import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Open modals, innermost last; only the top one handles keys. */
const stack: HTMLElement[] = [];

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Shared overlay for the drawer and dialogs: traps Tab focus, closes on Escape
 * and on a backdrop click, and returns focus to the element that opened it.
 */
export function Modal({ variant, label, onClose, initialFocus, children }: {
  variant: "drawer" | "dialog";
  label: string;
  onClose: () => void;
  /** CSS selector inside the panel to focus first. */
  initialFocus?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = panel.current!;
    (el.querySelector<HTMLElement>(initialFocus ?? FOCUSABLE) ?? el).focus();
    stack.push(el);
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== el) return;
      if (e.key === "Escape") {
        // Let an inner control (e.g. milestone edit) handle its own Escape first.
        if (e.defaultPrevented) return;
        e.preventDefault();
        onCloseRef.current();
      } else if (e.key === "Tab") {
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
        if (!items.length) { e.preventDefault(); el.focus(); return; }
        const first = items[0], last = items[items.length - 1];
        const active = document.activeElement;
        const outside = !active || active === el || !el.contains(active);
        if (outside) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
        else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
      }
    };
    // Keep focus inside even when a focused row is removed.
    const onFocusIn = (e: FocusEvent) => {
      if (stack[stack.length - 1] === el && !el.contains(e.target as Node)) el.focus();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);
    document.body.classList.add("modal-open");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocusIn);
      stack.splice(stack.indexOf(el), 1);
      if (!stack.length) document.body.classList.remove("modal-open");
      opener?.focus?.();
    };
  }, [initialFocus]);

  return createPortal(
    <div className={`scrim scrim-${variant}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} className={variant} role={variant === "dialog" ? "alertdialog" : "dialog"} aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
