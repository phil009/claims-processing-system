/** Smallest byte sequences that carry the right signature. Not real documents. */
export const PDF = Buffer.from("%PDF-1.7\n%test\n");
export const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

export const upload = (bytes: Buffer, name: string, type: string) =>
  new File([new Uint8Array(bytes)], name, { type });
export const pdf = (name = "scan.pdf") => upload(PDF, name, "application/pdf");
