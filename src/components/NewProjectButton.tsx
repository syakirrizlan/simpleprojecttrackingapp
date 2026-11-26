import { Icon } from "./Icon";
import { useProjectForm } from "./ProjectForm";

export function NewProjectButton() {
  const { openNew } = useProjectForm();
  return (
    <button type="button" className="btn" onClick={openNew}>
      <Icon name="plus" /> New project
    </button>
  );
}
