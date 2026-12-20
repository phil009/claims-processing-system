import { createHash } from "node:crypto";
import { MAX_FILE_BYTES, type AllowedMimeType } from "@/lib/validation/files";
import { ValidationError } from "../domain/errors";

export { MAX_FILE_BYTES };

const SIGNATURES: { mimeType: AllowedMimeType; extension: string; magic: number[] }[] = [
  { mimeType: "application/pdf", extension: "pdf", magic: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  { mimeType: "image/jpeg", extension: "jpg", magic: [0xff, 0xd8, 0xff] },
  { mimeType: "image/png", extension: "png", magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
];

export interface ValidatedFile {
  bytes: Buffer;
  filename: string;
  mimeType: AllowedMimeType;
  extension: string;
  sizeBytes: number;
  sha256: string;
}

/**
 * Accepts a PDF, JPEG or PNG up to 5 MB. The type is read from the file's first bytes; the name and
 * type the browser sends are only claims, and must agree with it.
 */
export async function validateUpload(field: string, file: File): Promise<ValidatedFile> {
  const invalid = (message: string) => new ValidationError([{ path: field, message }]);
  if (file.size === 0) throw invalid("This file is empty.");
  if (file.size > MAX_FILE_BYTES) throw invalid("This file is larger than 5 MB.");

  const bytes = Buffer.from(await file.arrayBuffer());
  const type = SIGNATURES.find(({ magic }) => magic.every((byte, i) => bytes[i] === byte));
  if (!type || type.mimeType !== file.type) throw invalid("Upload a PDF, JPEG or PNG file.");

  return {
    bytes,
    filename: displayName(file.name),
    mimeType: type.mimeType,
    extension: type.extension,
    sizeBytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

/** The original name is shown to staff but never used as a path. */
function displayName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  return base.replace(/\p{C}/gu, "").trim().slice(0, 120) || "document";
}
