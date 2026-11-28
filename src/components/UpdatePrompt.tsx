import { dismissUpdate, reloadToUpdate, usePwa } from "../lib/pwa";

/** D3: a new version is ready; the user decides when to reload. */
export function UpdatePrompt() {
  const { needRefresh } = usePwa();
  if (!needRefresh) return null;
  return (
    <div className="update-prompt" role="status" aria-live="polite">
      <span>Update ready</span>
      <button type="button" onClick={() => void reloadToUpdate()}>Reload</button>
      <button type="button" className="later" onClick={dismissUpdate}>Later</button>
    </div>
  );
}
