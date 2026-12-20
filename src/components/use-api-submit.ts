"use client";

import { useState } from "react";

export type FieldErrors = Record<string, string | undefined>;

interface ApiError {
  message: string;
  issues?: { path: string; message: string }[];
}

/** Posts to our API and sorts the server's errors into one general message and one per field. */
export function useApiSubmit(url: string, onDone: (data: unknown) => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  /** Stays pending after success: `onDone` navigates away or refreshes the page. */
  async function submit(body: FormData | Record<string, unknown>) {
    setPending(true);
    setError(undefined);
    setFieldErrors({});
    try {
      const res = await fetch(
        url,
        body instanceof FormData
          ? { method: "POST", body }
          : { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } },
      );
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

  return { pending, error, fieldErrors, submit };
}
