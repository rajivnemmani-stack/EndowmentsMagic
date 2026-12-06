import { z } from "zod";
import { guarded } from "@/modules/identity";
import { ApiError, body, updateOrgSettings } from "@/modules/platform";

const hour = z.number().int().min(0).max(24);
const Reminders = z
  .object({
    enabled: z.boolean(),
    everyDays: z.number().int().min(1, "Remind at most once a day").max(60),
    fromHour: hour,
    toHour: hour,
    maxCount: z.number().int().min(1).max(100).nullable(),
  })
  .refine((r) => r.fromHour < r.toHour, { message: "The 'from' hour must be before the 'until' hour", path: ["toHour"] });

/** PUT — automatic WhatsApp payment reminders: on/off, how often, at what hours, how many. */
export const PUT = guarded("messages.manage", async (req, me) => {
  if (!me.tenant.modules.includes("billing")) throw new ApiError(409, "no_billing", "Reminders are about customer bills, which this business does not use");
  const reminders = await body(req, Reminders);
  const org = await updateOrgSettings(me, { reminders });
  return { reminders: org.settings.reminders };
});
