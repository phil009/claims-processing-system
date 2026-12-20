import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { UserActor } from "@/server/domain/actor";
import { ConflictError } from "@/server/domain/errors";
import { callRoute } from "../helpers/routes";

let currentActor: UserActor | null = null;
vi.mock("@/server/auth/session", () => ({ getCurrentActor: vi.fn(async () => currentActor) }));
vi.mock("@/server/container", () => ({
  getContainer: () => ({ services: { notifications: { emailEnabled: false } } }),
}));

const { apiRoute } = await import("@/server/http/api-route");

const admin: UserActor = { kind: "user", id: "a-1", role: "ADMIN", email: "a@example.test", fullName: "A" };

const echo = apiRoute({
  roles: ["ADMIN"],
  body: z.strictObject({ note: z.string().max(10) }),
  successStatus: 201,
  handler: async ({ body }) => ({ received: body.note }),
});

beforeEach(() => {
  currentActor = admin;
});

describe("apiRoute wrapper", () => {
  it("returns the handler result in a data envelope with the success status", async () => {
    const res = await callRoute(echo, "/x", { method: "POST", body: { note: "hi" } });
    expect(res.status).toBe(201);
    expect(res.data).toEqual({ received: "hi" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("checks authentication before validating input", async () => {
    currentActor = null;
    const res = await callRoute(echo, "/x", { method: "POST", body: { nope: true } });
    expect(res.status).toBe(401);
  });

  it("rejects a cross-origin mutation", async () => {
    const res = await callRoute(echo, "/x", {
      method: "POST",
      body: { note: "hi" },
      headers: { origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
  });

  it("allows a same-origin mutation", async () => {
    const res = await callRoute(echo, "/x", {
      method: "POST",
      body: { note: "hi" },
      headers: { origin: "http://localhost:3000" },
    });
    expect(res.status).toBe(201);
  });

  it("requires a JSON content type", async () => {
    const res = await callRoute(echo, "/x", {
      method: "POST",
      body: "note=hi",
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect(res.status).toBe(422);
  });

  it("rejects malformed JSON", async () => {
    const res = await callRoute(echo, "/x", { method: "POST", body: "{not json" });
    expect(res.status).toBe(422);
  });

  it("rejects bodies over 64 KiB", async () => {
    const res = await callRoute(echo, "/x", { method: "POST", body: { note: "x".repeat(70_000) } });
    expect(res.status).toBe(422);
    expect(res.error?.issues).toEqual([{ path: "body", message: "Request body is too large." }]);
  });

  it("rejects unknown keys and reports paths without echoing input values", async () => {
    const res = await callRoute(echo, "/x", {
      method: "POST",
      body: { note: "secret-value-123", role: "ADMIN" },
    });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.error)).not.toContain("secret-value-123");
  });

  it("maps domain errors to their status and code", async () => {
    const conflict = apiRoute({
      roles: ["ADMIN"],
      handler: async () => {
        throw new ConflictError("Claim changed.");
      },
    });
    const res = await callRoute(conflict, "/x");
    expect(res.status).toBe(409);
    expect(res.error).toMatchObject({ code: "CONFLICT", message: "Claim changed." });
  });

  it("hides unexpected error details behind a generic 500", async () => {
    const boom = apiRoute({
      roles: ["ADMIN"],
      handler: async () => {
        throw new Error("connection to db-internal:5432 failed for user x@y");
      },
    });
    const res = await callRoute(boom, "/x");
    expect(res.status).toBe(500);
    expect(res.error?.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(res.error)).not.toContain("db-internal");
  });
});
