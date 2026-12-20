import { describe, expect, it, vi } from "vitest";
import { createHttpAnnuityDirectory } from "@/server/annuity/directory";
import { IDS, policyDetails } from "../fixtures/annuity-events";

const answering = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
const directory = (fetch: typeof globalThis.fetch, secret: string | undefined = "s".repeat(32)) =>
  createHttpAnnuityDirectory({ baseUrl: "http://127.0.0.1:3000", secret, fetch });

describe("HTTP annuity directory", () => {
  it("asks the agreed address with the bearer secret, and drops the phone number", async () => {
    const withPhone = policyDetails.beneficiaries.map((b) => ({ ...b, phone: "0803", shareBps: 5000 }));
    const fetch = answering(200, { ...policyDetails, policyNumber: "LCA-1", beneficiaries: withPhone });
    expect(await directory(fetch).getPolicy(IDS.policy)).toEqual(policyDetails);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(`http://127.0.0.1:3000/api/integrations/claims/policies/${IDS.policy}`);
    expect(init).toMatchObject({ headers: { authorization: `Bearer ${"s".repeat(32)}` }, redirect: "error" });
  });

  it.each([
    ["an error status", answering(404, {})],
    ["an unexpected shape", answering(200, { policyId: IDS.policy })],
    ["another policy's details", answering(200, { ...policyDetails, policyId: IDS.customer })],
  ])("throws on %s", async (_name, fetch) => {
    await expect(directory(fetch).getPolicy(IDS.policy)).rejects.toThrow();
  });

  it("does not call out without a secret", async () => {
    const fetch = answering(200, policyDetails);
    const unset = createHttpAnnuityDirectory({ baseUrl: "http://127.0.0.1:3000", secret: undefined, fetch });
    await expect(unset.getPolicy(IDS.policy)).rejects.toThrow(/not set/);
    expect(fetch).not.toHaveBeenCalled();
  });
});
