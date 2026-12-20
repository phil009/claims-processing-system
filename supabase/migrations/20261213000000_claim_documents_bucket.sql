-- Private bucket for claim evidence (death certificates, ID documents).
--   * public = false: objects are never reachable by URL without a signature.
--   * Size and MIME limits are enforced by Storage itself, in addition to the application's own
--     checks (magic-byte sniffing, per-type limits) in src/server/storage/file-validation.ts.
--   * No storage.objects policies are created, so the anon/authenticated roles have no access.
--     The server uploads and signs URLs with the secret key, after its own authorization checks.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'claim-documents',
  'claim-documents',
  false,
  5242880, -- 5 MiB
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
