import { z } from "zod";

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().default(4000),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    // Shared secret between the web app and the API. When set, rate limits trust the client address
    // the web app forwards (x-client-ip) and nothing a caller can forge (see lib/clientIp.ts).
    WEB_PROXY_SECRET: z.string().min(16).optional(),
    // How many reverse proxies sit in front of the API (Express "trust proxy" hop count).
    // Production runs Vercel (web, forwards the real client IP) -> Render (adds its own hop),
    // so the real client is 2 hops from the app. Local development has 1.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),
    JWT_EXPIRES_IN: z.string().default("15m"),
    REFRESH_EXPIRES_IN: z.string().default("30d"),
    WEB_URL: z.string().url(),
    API_URL: z.string().url(),
    // Required in production; can be empty in development (auth routes will fail at runtime if missing)
    GOOGLE_CLIENT_ID: z.string().default(""),
    GOOGLE_CLIENT_SECRET: z.string().default(""),
    DISCORD_CLIENT_ID: z.string().default(""),
    DISCORD_CLIENT_SECRET: z.string().default(""),
    CLOUDINARY_CLOUD_NAME: z.string().default(""),
    CLOUDINARY_API_KEY: z.string().default(""),
    CLOUDINARY_API_SECRET: z.string().default(""),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== "production") return;

    const required: Array<keyof typeof data> = [
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "DISCORD_CLIENT_ID",
      "DISCORD_CLIENT_SECRET",
      "CLOUDINARY_CLOUD_NAME",
      "CLOUDINARY_API_KEY",
      "CLOUDINARY_API_SECRET",
    ];

    for (const key of required) {
      if (!data[key]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${key} is required in production`,
          path: [key],
        });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
