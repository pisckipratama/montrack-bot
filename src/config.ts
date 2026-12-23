import { z } from "zod";

const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);
const requiredText = z.preprocess(emptyToUndefined, z.string({ error: "wajib diisi" }));
const optionalText = z.preprocess(emptyToUndefined, z.string().optional());

const ConfigSchema = z
  .object({
    TELEGRAM_BOT_TOKEN: requiredText,
    ALLOWED_CHAT_ID: z.preprocess(emptyToUndefined, z.coerce.number().int().optional()),
    SPREADSHEET_ID: requiredText,
    PAKAI_AI: z.preprocess(emptyToUndefined, z.enum(["ya", "tidak"], { error: "isi ya atau tidak" }).default("tidak")),
    ANTHROPIC_API_KEY: optionalText,
    WEBHOOK_URL: z.preprocess(emptyToUndefined, z.url().startsWith("https://").optional()),
    WEBHOOK_SECRET: optionalText,
    PORT: z.coerce.number().int().default(8080),
  })
  .refine((c) => c.PAKAI_AI === "tidak" || c.ANTHROPIC_API_KEY, {
    path: ["ANTHROPIC_API_KEY"],
    error: "wajib diisi saat PAKAI_AI=ya",
  })
  .refine((c) => !c.WEBHOOK_URL || /^[\w-]{16,256}$/.test(c.WEBHOOK_SECRET ?? ""), {
    path: ["WEBHOOK_SECRET"],
    error: "wajib diisi saat WEBHOOK_URL dipakai: 16-256 karakter A-Z, a-z, 0-9, _ atau -",
  });

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = ConfigSchema.safeParse(env);
  if (result.success) return result.data;
  const detail = result.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Pengaturan .env belum lengkap:\n${detail}`);
}
