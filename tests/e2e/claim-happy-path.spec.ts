/** One claim from filing to Paid, with each person in their own browser session. */
import { expect, test, type Browser, type Page } from "@playwright/test";

/** Seeded with no claim on it. Fatima Musa is the only beneficiary. */
const POLICY_NUMBER = "LC-TL-100010";

const file = (name: string) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.7\n% fictional test document\n"),
});

async function signIn(browser: Browser, email: string): Promise<Page> {
  const password = process.env.SEED_USER_PASSWORD;
  if (!password) throw new Error("SEED_USER_PASSWORD is not set (see .env.example).");
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  return page;
}

test("a claim is filed, assigned, approved and paid", async ({ browser }) => {
  const claimant = await signIn(browser, "fatima.musa@example.test");
  const admin = await signIn(browser, "admin@lifecore.test");
  const officer = await signIn(browser, "officer.bello@lifecore.test");
  let reference = "";
  let claimId = "";

  await test.step("the claimant files a claim", async () => {
    await claimant.getByRole("link", { name: "File a claim" }).click();
    await claimant.getByLabel("Policy number").fill(POLICY_NUMBER);
    await claimant.getByLabel("Date of death").fill("2026-12-01");
    await claimant.getByLabel("Death certificate").setInputFiles(file("certificate.pdf"));
    await claimant.getByLabel("Your ID").setInputFiles(file("id.pdf"));
    await claimant.getByRole("button", { name: "Submit claim" }).click();
    await claimant.waitForURL(/\/claims\/[0-9a-f-]{36}$/);
    claimId = claimant.url().split("/").pop()!;
    reference = await claimant.getByRole("heading", { level: 1 }).innerText();
    await expect(claimant.getByText("Submitted").first()).toBeVisible();
  });

  await test.step("an officer cannot open it before it is theirs", async () => {
    expect((await officer.goto(`/officer/claims/${claimId}`))?.status()).toBe(404);
  });

  await test.step("the admin assigns it", async () => {
    await admin.reload();
    const row = admin.getByRole("listitem").filter({ hasText: reference });
    const choice = await row.getByRole("option", { name: /Tunde Bello/ }).getAttribute("value");
    await row.getByRole("combobox").selectOption(choice);
    await row.getByRole("button", { name: "Assign" }).click();
    await expect(row).toHaveCount(0);
  });

  await test.step("the officer opens a document and confirms the beneficiary", async () => {
    await officer.goto(`/officer/claims/${claimId}`);
    await officer.getByRole("button", { name: "View" }).first().click();
    await expect(officer.getByTitle("Document", { exact: true })).toBeVisible();
    await expect(officer.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
    await officer.getByRole("button", { name: "ID matches this person" }).click();
    await expect(officer.getByText("Confirmed as the claimant")).toBeVisible();
  });

  await test.step("approving pays it, and the webhook makes it Paid", async () => {
    await officer.getByLabel("Why it is approved").fill("ID and certificate checked.");
    await officer.getByRole("button", { name: "Approve ₦8,000,000.00" }).click();
    // No reload: the page follows the payment by itself.
    await expect(officer.getByRole("heading", { name: "Close" })).toBeVisible();
    await expect(officer.getByText("Confirmed", { exact: true }).first()).toBeVisible();
  });

  await test.step("the claimant is told, without the officer's note", async () => {
    await claimant.goto("/notifications");
    await expect(claimant.getByText("Your claim has been paid").first()).toBeVisible();
    await claimant.goto(`/claims/${claimId}`);
    await expect(claimant.getByText("Paid", { exact: true }).first()).toBeVisible();
    await expect(claimant.getByText("ID and certificate checked.")).toHaveCount(0);
  });
});
