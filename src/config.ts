import { z } from "zod";

const kosongJadiUndefined = (v: unknown) => (v === "" ? undefined : v);
const wajib = z.preprocess(kosongJadiUndefined, z.string({ error: "wajib diisi" }));
const opsional = z.preprocess(kosongJadiUndefined, z.string().optional());

const Skema = z
  .object({
    TELEGRAM_BOT_TOKEN: wajib,
    ALLOWED_CHAT_ID: z.preprocess(kosongJadiUndefined, z.coerce.number().int().optional()),
    SPREADSHEET_ID: wajib,
    PAKAI_AI: z.preprocess(kosongJadiUndefined, z.enum(["ya", "tidak"], { error: "isi ya atau tidak" }).default("tidak")),
    ANTHROPIC_API_KEY: opsional,
    WEBHOOK_URL: z.preprocess(kosongJadiUndefined, z.url().startsWith("https://").optional()),
    WEBHOOK_SECRET: opsional,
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

export type Config = z.infer<typeof Skema>;

export function bacaConfig(env: NodeJS.ProcessEnv): Config {
  const hasil = Skema.safeParse(env);
  if (hasil.success) return hasil.data;
  const detail = hasil.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Pengaturan .env belum lengkap:\n${detail}`);
}
