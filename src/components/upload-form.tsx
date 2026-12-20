"use client";

import type { FormEvent, ReactNode } from "react";
import { useApiSubmit, type FieldErrors } from "./use-api-submit";

interface UploadFormProps {
  action: string;
  submitLabel: string;
  /** Called with the `data` of a successful answer. */
  onDone: (data: unknown) => void;
  children: (errors: FieldErrors) => ReactNode;
}

/** Posts a form with files to our API and shows the server's errors beside the fields they belong to. */
export function UploadForm({ action, submitLabel, onDone, children }: UploadFormProps) {
  const { pending, error, fieldErrors, submit } = useApiSubmit(action, onDone);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    // A browser sends an empty file for each input left blank; leave those out.
    for (const [name, value] of [...body]) {
      if (value instanceof File && value.size === 0 && value.name === "") body.delete(name);
    }
    void submit(body);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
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
