import { NextRequest } from "next/server";

type Handler = (
  req: NextRequest,
  ctx: { params: Promise<Record<string, string | string[] | undefined>> },
) => Promise<Response>;

export async function callRoute(
  handler: Handler,
  path: string,
  options: {
    method?: string;
    params?: Record<string, string>;
    body?: unknown;
    headers?: Record<string, string>;
    /** Sent as multipart/form-data, as a browser would. */
    form?: Record<string, string | File>;
  } = {},
) {
  const headers = new Headers({ host: "localhost:3000", ...options.headers });
  if (options.body !== undefined && !headers.has("content-type"))
    headers.set("content-type", "application/json");
  if (options.form) headers.set("origin", options.headers?.origin ?? "http://localhost:3000");
  const req = new NextRequest(new URL(path, "http://localhost:3000"), {
    method: options.method ?? "GET",
    headers,
    body: options.form
      ? toFormData(options.form)
      : options.body === undefined
        ? undefined
        : typeof options.body === "string"
          ? options.body
          : JSON.stringify(options.body),
  });
  const res = await handler(req, { params: Promise.resolve(options.params ?? {}) });
  const json = (await res.json()) as {
    data?: unknown;
    error?: { code: string; message: string; issues?: unknown };
  };
  return { status: res.status, headers: res.headers, ...json };
}

function toFormData(fields: Record<string, string | File>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return form;
}
