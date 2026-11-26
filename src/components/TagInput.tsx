import { useId, useState } from "react";
import { normaliseTags } from "../lib/validate";

/** A datalist pick arrives as insertReplacementText (Chrome/Firefox) or with no inputType (Safari). */
const isPick = (e: Event) => {
  const t = (e as InputEvent).inputType;
  return t === "insertReplacementText" || t === undefined || t === "";
};

/** Chip input: Enter or comma adds a tag, Backspace on empty removes the last one. */
export function TagInput({ id, value, onChange, suggestions, invalid, describedBy }: {
  id: string;
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions: string[];
  invalid?: boolean;
  describedBy?: string;
}) {
  const [text, setText] = useState("");
  const listId = useId();
  const commit = (raw: string) => {
    if (!raw.trim()) return;
    onChange(normaliseTags([...value, ...raw.split(",")]));
    setText("");
  };
  const lower = new Set(value.map((t) => t.toLowerCase()));

  return (
    <div className={`taginput${invalid ? " is-invalid" : ""}`}>
      {value.map((t, i) => (
        <span key={t} className="tag">
          {t}
          <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button>
        </span>
      ))}
      <input
        id={id}
        list={listId}
        value={text}
        placeholder={value.length ? "" : "Type and press Enter"}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => {
          const v = e.target.value;
          // Picking a datalist suggestion fires a change with the full value.
          if (v.includes(",")) commit(v);
          else if (isPick(e.nativeEvent) && suggestions.includes(v) && !lower.has(v.toLowerCase())) commit(v);
          else setText(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); commit(text); }
          else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => commit(text)}
      />
      <datalist id={listId}>
        {suggestions.filter((s) => !lower.has(s.toLowerCase())).map((s) => <option key={s} value={s} />)}
      </datalist>
    </div>
  );
}
