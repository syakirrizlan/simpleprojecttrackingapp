import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

interface ToastMsg { id: number; text: string; tone: "ok" | "error"; undo?: () => void | Promise<void> }
interface ToastApi {
  /** Show a short message. Pass `undo` to add an Undo button (shown for 6 seconds). */
  show: (text: string, opts?: { undo?: () => void | Promise<void>; tone?: "ok" | "error" }) => void;
  /** Show an error from a caught exception. */
  error: (e: unknown) => void;
}

const Ctx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const remaining = useRef(0);
  const startedAt = useRef(0);
  const seq = useRef(0);

  const show = useCallback<ToastApi["show"]>((text, opts = {}) => {
    window.clearTimeout(timer.current);
    const id = ++seq.current;
    setMsg({ id, text, tone: opts.tone ?? "ok", undo: opts.undo });
    remaining.current = opts.undo ? 6000 : 3500;
    startedAt.current = Date.now();
    timer.current = window.setTimeout(() => setMsg((m) => (m?.id === id ? null : m)), remaining.current);
  }, []);
  const error = useCallback<ToastApi["error"]>(
    (e) => show(e instanceof Error ? e.message : "Something went wrong. Try again.", { tone: "error" }),
    [show],
  );
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Pause while the pointer or keyboard focus is on the toast, so Undo stays available.
  const pause = () => {
    if (!msg) return;
    window.clearTimeout(timer.current);
    remaining.current = Math.max(1500, remaining.current - (Date.now() - startedAt.current));
  };
  const resume = () => {
    if (!msg) return;
    const id = msg.id;
    startedAt.current = Date.now();
    timer.current = window.setTimeout(() => setMsg((m) => (m?.id === id ? null : m)), remaining.current);
  };

  const undo = async () => {
    const fn = msg?.undo;
    setMsg(null);
    try {
      await fn?.();
    } catch (e) {
      error(e);
    }
  };

  // Stable value, so components that depend on the toast API don't re-run effects on every message.
  const api = useMemo(() => ({ show, error }), [show, error]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {msg && (
          <div className={`toast${msg.tone === "error" ? " is-error" : ""}`} key={msg.id}
            onPointerEnter={pause} onPointerLeave={resume} onFocus={pause} onBlur={resume}>
            <span>{msg.text}</span>
            {msg.undo && <button type="button" onClick={undo}>Undo</button>}
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
