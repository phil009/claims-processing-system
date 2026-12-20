"use client";

import { useState } from "react";
import { formatDateTime } from "@/lib/format";
import type { ClaimDocumentDto } from "@/server/services/claim-query.service";

const LABEL: Record<string, string> = {
  DEATH_CERTIFICATE: "Death certificate",
  CLAIMANT_ID: "Claimant's ID",
  SUPPORTING: "Supporting document",
};

interface Shown {
  id: string;
  url: string;
  mimeType: string;
}

/** Asks for a fresh short-lived link each time a document is opened, so every view is audited. */
export function DocumentViewer({ documents }: { documents: ClaimDocumentDto[] }) {
  const [shown, setShown] = useState<Shown>();
  const [error, setError] = useState<string>();

  async function open(id: string) {
    setError(undefined);
    setShown(undefined);
    try {
      const res = await fetch(`/api/documents/${id}/signed-url`);
      const answer = (await res.json()) as { data?: { url: string; mimeType: string } };
      if (answer.data) return setShown({ id, ...answer.data });
    } catch {
      // Reported below.
    }
    setError("This document could not be opened. Please try again.");
  }

  if (documents.length === 0) return <p className="text-sm text-slate-600">No documents.</p>;
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-slate-100">
        {documents.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <div className="min-w-0">
              <p className="font-medium">
                {LABEL[d.type]}
                {d.replaced && <span className="ml-2 text-xs font-normal text-slate-500">Replaced</span>}
              </p>
              <p className="truncate text-xs text-slate-500">
                {d.filename} · {formatDateTime(d.uploadedAt)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => open(d.id)}
              aria-pressed={shown?.id === d.id}
              className="shrink-0 rounded-md border border-slate-300 px-3 py-1.5 hover:bg-slate-50 aria-pressed:bg-brand-50"
            >
              View
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {shown &&
        (shown.mimeType === "application/pdf" ? (
          <iframe
            key={shown.url}
            src={shown.url}
            title="Document"
            className="h-[32rem] w-full rounded-md border border-slate-200"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- private, short-lived link: must not go through the image cache
          <img src={shown.url} alt="Document" className="w-full rounded-md border border-slate-200" />
        ))}
    </div>
  );
}
