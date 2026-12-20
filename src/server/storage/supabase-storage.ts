import "server-only";
import { serverEnv } from "../env";
import { getSupabaseAdmin } from "../supabase/admin-client";
import type { FileStorage } from "./file-storage";

export function createSupabaseStorage(): FileStorage {
  const bucket = () => getSupabaseAdmin().storage.from(serverEnv().SUPABASE_STORAGE_BUCKET);
  return {
    async put(key, bytes, mimeType) {
      const { error } = await bucket().upload(key, bytes, { contentType: mimeType, upsert: false });
      if (error) throw new Error("Document upload failed", { cause: error });
    },
    async signedUrl(key, expiresInSeconds) {
      const { data, error } = await bucket().createSignedUrl(key, expiresInSeconds);
      if (error) throw new Error("Could not sign a document link", { cause: error });
      return data.signedUrl;
    },
    async remove(keys) {
      const { error } = await bucket().remove(keys);
      if (error) throw new Error("Document removal failed", { cause: error });
    },
  };
}
