import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/domain/errors";
import { MAX_FILE_BYTES, validateUpload } from "@/server/storage/file-validation";
import { PDF, PNG, upload } from "../helpers/files";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

describe("validateUpload", () => {
  it.each([
    ["application/pdf", PDF, "pdf"],
    ["image/png", PNG, "png"],
    ["image/jpeg", JPEG, "jpg"],
  ])("accepts %s", async (type, bytes, extension) => {
    const file = await validateUpload("doc", upload(bytes, "scan", type));
    expect(file).toMatchObject({ mimeType: type, extension, sizeBytes: bytes.length });
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ["an empty file", upload(Buffer.alloc(0), "a.pdf", "application/pdf")],
    ["a script named .pdf", upload(Buffer.from("<script>alert(1)</script>"), "a.pdf", "application/pdf")],
    ["contents that differ from the declared type", upload(PNG, "a.pdf", "application/pdf")],
    ["a type we do not take", upload(Buffer.from("GIF89a"), "a.gif", "image/gif")],
    [
      "a file over the limit",
      upload(Buffer.concat([PDF, Buffer.alloc(MAX_FILE_BYTES)]), "a.pdf", "application/pdf"),
    ],
  ])("rejects %s", async (_name, file) => {
    await expect(validateUpload("doc", file)).rejects.toThrow(ValidationError);
  });

  it("cleans the display name: no path, control characters or excess length", async () => {
    const name = async (n: string) =>
      (await validateUpload("doc", upload(PDF, n, "application/pdf"))).filename;
    expect(await name("../../etc/passwd")).toBe("passwd");
    expect(await name("C:\\temp\\id\u0000\n.pdf")).toBe("id.pdf");
    expect((await name("x".repeat(500))).length).toBeLessThanOrEqual(120);
    expect(await name("/")).toBe("document");
  });
});
