"use client";
import { useActionState, useState } from "react";
import type { ActionResult } from "@/lib/actions";

type Props = {
  action: (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
  submitLabel: string;
  children?: React.ReactNode;
  inline?: boolean;
  variant?: "primary" | "link" | "danger";
};

// A form wired to a server action, showing the result (success, error, or a
// link to copy) underneath.
export function ActionForm({ action, submitLabel, children, inline, variant = "primary" }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const [copied, setCopied] = useState(false);

  return (
    <form action={formAction} className={inline ? "inline-form" : "stack-form"}>
      {children}
      <button type="submit" disabled={pending} className={variant === "primary" ? undefined : variant}>
        {pending ? "Working…" : submitLabel}
      </button>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.ok && <p className="ok" role="status">{state.ok}</p>}
      {state.link && (
        <div className="copy-link">
          <input readOnly value={state.link} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(state.link!);
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
    </form>
  );
}
