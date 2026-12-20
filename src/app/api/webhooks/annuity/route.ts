import { after } from "next/server";
import { annuityEventSchema } from "@/server/annuity/events";
import { getContainer } from "@/server/container";
import { serverEnv } from "@/server/env";
import { webhookRoute } from "@/server/http/webhook-route";

/** Events from the annuity platform. */
export const POST = webhookRoute({
  secret: () => serverEnv().ANNUITY_WEBHOOK_SECRET,
  headerPrefix: "x-lifecore",
  schema: annuityEventSchema,
  async receive(event) {
    const { annuityEvents } = getContainer().services;
    const result = await annuityEvents.receive(event);
    after(() => annuityEvents.fetchMissingDetails());
    return result;
  },
});
