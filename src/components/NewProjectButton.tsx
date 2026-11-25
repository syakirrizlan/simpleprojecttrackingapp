import { Icon } from "./Icon";

/** Placeholder until the create/edit form lands in the MVP step. */
export function NewProjectButton() {
  return (
    <button type="button" className="btn" disabled title="Create and edit forms come in the next step">
      <Icon name="plus" /> New project
    </button>
  );
}
