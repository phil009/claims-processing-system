/** Shared by the browser form (for early feedback) and the server (which decides). */
export const ALLOWED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
