import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";

/** Automatic texts. {first} = first name, {company} = business name, {best_discount} = biggest Care Plan discount, e.g. "20%". */
export const messageSettingsSchema = z.object({
  postJob: z.object({
    enabled: z.boolean(),
    /** Hours after "End job" / completed. */
    delayHours: z.number().int().min(1).max(168),
    text: z.string().trim().min(10, "Write the follow-up text").max(900),
    /** Also after Care Plan visits (members already have a plan, so this is off by default). */
    includePlanVisits: z.boolean(),
  }),
  /**
   * Appointment texts. Extra placeholders: {when} = date and time, {address} = service address,
   * {tech} = the crew member's name, {link} = the customer's confirm page.
   */
  appointment: z.object({
    /** Ask for confirmation automatically whenever a job is scheduled (staff can untick it per job). */
    askByDefault: z.boolean(),
    requestText: z
      .string()
      .trim()
      .min(10, "Write the confirmation request")
      .max(600)
      .refine((t) => t.includes("{link}"), "The confirmation request needs {link} so the customer can tap to confirm."),
    confirmedText: z.string().trim().min(10, "Write the confirmed text").max(600),
    onMyWayText: z.string().trim().min(10, "Write the on-my-way text").max(600),
    /** Attach the crew member's photo to the confirmed and on-my-way texts (MMS). */
    sendPhoto: z.boolean(),
  }),
  /**
   * Text the crew when a customer accepts an estimate online. {name} = the crew member's first name,
   * {customer} = the customer's name, {number} = estimate number, {services} = the work bought,
   * {address} = service address, {link} = the new job in the CRM.
   */
  crewAlert: z.object({
    enabled: z.boolean(),
    recipients: z
      .array(
        z.object({
          name: z.string().trim().min(1, "Name each person to text").max(60),
          phone: z
            .string()
            .trim()
            .refine((v) => v.replace(/\D/g, "").length >= 10, "Enter a 10-digit mobile number for each person"),
        }),
      )
      .max(10),
    text: z
      .string()
      .trim()
      .min(10, "Write the crew text")
      .max(600)
      .refine((t) => t.includes("{link}"), "The crew text needs {link} so they can open the job."),
  }),
  /**
   * When a job is completed: text the customer a link to their before & after photos
   * ({link}), with the first after photo attached. Only sent when the job has after photos.
   */
  jobDone: z.object({
    enabled: z.boolean(),
    text: z
      .string()
      .trim()
      .min(10, "Write the job-done text")
      .max(600)
      .refine((t) => t.includes("{link}"), "The job-done text needs {link} so the customer can see the photos."),
  }),
});

export type MessageSettings = z.infer<typeof messageSettingsSchema>;

export const DEFAULT_MESSAGE_SETTINGS: MessageSettings = {
  postJob: {
    enabled: true,
    delayHours: 24,
    text:
      "Hi {first}, it's Nick with {company}. Thanks again for letting us take care of your property! How does everything look? " +
      "If you'd like to keep it looking this way, ask me about our Care Plans — members save up to {best_discount} on every visit.",
    includePlanVisits: false,
  },
  appointment: {
    askByDefault: true,
    requestText:
      "Hi {first}, welcome to {company}! You're booked for {when} at {address}. Please tap to confirm: {link} (or just reply YES).",
    confirmedText: "You're confirmed, {first}! {tech} is going to be at your house {when}. See you then!",
    onMyWayText: "Hi {first}, {tech} from {company} is on the way and is going to be at your house shortly.",
    sendPhoto: true,
  },
  crewAlert: {
    enabled: true,
    recipients: [],
    text: "Hey {name}, {customer} just accepted estimate #{number}: {services}. Open the job in the CRM: {link}",
  },
  jobDone: {
    enabled: true,
    text: "Hi {first}, your job is all done! Here's your property before and after: {link} Thanks for choosing {company}!",
  },
};

export async function getMessageSettings(): Promise<MessageSettings> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "messages"));
  const saved = (row?.value ?? {}) as Partial<MessageSettings>;
  // Section by section, so settings saved before a section existed pick up its defaults.
  const merged = {
    postJob: { ...DEFAULT_MESSAGE_SETTINGS.postJob, ...saved.postJob },
    appointment: { ...DEFAULT_MESSAGE_SETTINGS.appointment, ...saved.appointment },
    crewAlert: { ...DEFAULT_MESSAGE_SETTINGS.crewAlert, ...saved.crewAlert },
    jobDone: { ...DEFAULT_MESSAGE_SETTINGS.jobDone, ...saved.jobDone },
  };
  const parsed = messageSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_MESSAGE_SETTINGS;
}

export async function saveMessageSettings(value: MessageSettings, by: string) {
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ key: "messages", value, updatedBy: by })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
}
