import { afterAll } from "vitest";
import { loadTestEnv } from "./load-test-env";

loadTestEnv();

afterAll(async () => {
  const { disconnectTestDb } = await import("./db");
  await disconnectTestDb();
});
