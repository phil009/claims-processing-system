"use client";

import { useRouter } from "next/navigation";
import { useId, type FormEvent, type ReactNode } from "react";
import { useApiSubmit } from "../use-api-submit";

interface ActionFormProps {
  url: string;
  /** Sent with whatever the fields hold, e.g. the claim version. */
  values?: Record<string, string | number>;
  submitLabel: string;
  tone?: "primary" | "danger" | "plain";
  /** Adds a text box named "reason". */
  reason?: { label: string; hint: string; defaultValue?: string };
  children?: ReactNode;
}

const TONES = {
  primary: "bg-brand-600 text-white hover:bg-brand-700",
  danger: "bg-red-700 text-white hover:bg-red-800",
  plain: "border border-slate-300 bg-white hover:bg-slate-50",
};

/** One staff action: posts JSON to our API, then reloads the page's data. */
export function ActionForm({
  url,
  values,
  submitLabel,
  tone = "primary",
  reason,
  children,
}: ActionFormProps) {
  const router = useRouter();
  const id = useId();
  const { pending, error, fieldErrors, submit } = useApiSubmit(url, () => router.refresh());
  // These forms have one field at most, so one line under it says everything.
  const message = Object.values(fieldErrors)[0] ?? error;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit({ ...Object.fromEntries(new FormData(event.currentTarget)), ...values });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3" noValidate>
      {children}
      {reason && (
        <div className="space-y-1">
          <label htmlFor={id} className="block text-sm font-medium text-slate-700">
            {reason.label}
          </label>
          <textarea
            id={id}
            name="reason"
            rows={3}
            maxLength={1000}
            defaultValue={reason.defaultValue}
            aria-describedby={`${id}-hint`}
            className="block w-full rounded-md border border-slate-300 px-3 py-2 text-base focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none sm:text-sm"
          />
          <p id={`${id}-hint`} className="text-xs text-slate-500">
            {reason.hint}
          </p>
        </div>
      )}
      {message && (
        <p role="alert" className="text-sm text-red-700">
          {message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className={`rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60 ${TONES[tone]}`}
      >
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
