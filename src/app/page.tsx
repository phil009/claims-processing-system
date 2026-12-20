import { redirect } from "next/navigation";
import { getCurrentActor } from "@/server/auth/session";
import { homePathFor } from "@/server/auth/page-guards";

/** Per-user content: always rendered at request time, never prerendered or cached. */
export const dynamic = "force-dynamic";

/** Entry point: send each role to its own home. */
export default async function Home() {
  const actor = await getCurrentActor();
  redirect(actor ? homePathFor(actor.role) : "/login");
}
