"use client";

import { useState, type FormEvent, type ReactNode } from "react";

export type FieldErrors = Record<string, string | undefined>;

interface UploadFormProps {
  action: string;
  submitLabel: string;
  /** Called with the `data` of a successful answer. */
  onDone: (data: unknown) => void;
  children: (errors: FieldErrors) => ReactNode;
}

interface ApiError {
  message: string;
  issues?: { path: string; message: string }[];
}

/** Posts a form with files to our API and shows the server's errors beside the fields they belong to. */
export function UploadForm({ action, submitLabel, onDone, children }: UploadFormProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    // A browser sends an empty file for each input left blank; leave those out.
    for (const [name, value] of [...body]) {
      if (value instanceof File && value.size === 0 && value.name === "") body.delete(name);
    }
    setPending(true);
    setError(undefined);
    setFieldErrors({});
    try {
      const res = await fetch(action, { method: "POST", body });
      const answer = (await res.json()) as { data?: unknown; error?: ApiError };
      if (res.ok) return onDone(answer.data);
      showError(answer.error);
    } catch {
      setError("We could not reach the server. Check your connection and try again.");
    }
    setPending(false);
  }

  function showError(apiError: ApiError | undefined) {
    const fields: FieldErrors = {};
    const general: string[] = [];
    for (const { path, message } of apiError?.issues ?? []) {
      const field = path.replace(/^body\.?/, "");
      if (field) fields[field] ??= message;
      else general.push(message);
    }
    setFieldErrors(fields);
    const checkFields = Object.keys(fields).length > 0 ? "Please check the fields marked below." : undefined;
    setError(general[0] ?? checkFields ?? apiError?.message ?? "Something went wrong. Please try again.");
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      {error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {children(fieldErrors)}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-md bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700 disabled:opacity-60 sm:w-auto"
      >
        {pending ? "Sending…" : submitLabel}
      </button>
    </form>
  );
}
