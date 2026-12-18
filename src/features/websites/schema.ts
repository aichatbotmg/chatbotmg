import { z } from "zod";

/** Public site identifier: lowercase words separated by single hyphens. Not a credential. */
export const siteKeySchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "site key must be lowercase kebab-case")
  .min(2)
  .max(64);

/** An exact web origin such as https://www.example.com (no path, no wildcard). */
export const originSchema = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.origin === value &&
      !value.includes("*")
    );
  } catch {
    return false;
  }
}, "must be an exact origin like https://www.example.com");

export const launcherPositionSchema = z.enum(["bottom-right", "bottom-left"]);

const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "must be a #RRGGBB colour");

export const websiteConfigSchema = z.object({
  siteKey: siteKeySchema,
  name: z.string().min(1),
  /** Project slug this website focuses on; null for the corporate site. */
  defaultProjectSlug: z.string().nullable(),
  displayName: z.string().min(1).max(60),
  branding: z.object({
    logoUrl: z.url().nullable(),
    primaryColor: colorSchema,
    primaryTextColor: colorSchema,
    /** True while colours are neutral placeholders awaiting approved brand assets. */
    isPlaceholder: z.boolean(),
  }),
  launcher: z.object({
    position: launcherPositionSchema,
    offsetX: z.number().int().min(0).max(400),
    offsetY: z.number().int().min(0).max(400),
    label: z.string().min(1).max(40),
  }),
  welcomeMessage: z.string().min(1).max(500),
  suggestedQuestions: z.array(z.string().min(1).max(120)).max(6),
  contact: z.object({
    phone: z.string().nullable(),
    whatsapp: z.string().nullable(),
    email: z.email().nullable(),
  }),
  features: z.object({
    leadCapture: z.boolean(),
    siteVisitRequests: z.boolean(),
    feedback: z.boolean(),
  }),
  /** Exact origins allowed to embed the chat iframe (frame-ancestors). */
  allowedOrigins: z.array(originSchema),
  isActive: z.boolean(),
  /** Only served when APP_ENV is development or test. */
  devOnly: z.boolean(),
});

export type WebsiteConfig = z.infer<typeof websiteConfigSchema>;

/** Fields that are safe to send to any browser. */
export type PublicWebsiteConfig = Pick<
  WebsiteConfig,
  | "siteKey"
  | "displayName"
  | "branding"
  | "launcher"
  | "welcomeMessage"
  | "suggestedQuestions"
  | "contact"
  | "features"
>;

export function toPublicWebsiteConfig(config: WebsiteConfig): PublicWebsiteConfig {
  const {
    siteKey,
    displayName,
    branding,
    launcher,
    welcomeMessage,
    suggestedQuestions,
    contact,
    features,
  } = config;
  return {
    siteKey,
    displayName,
    branding,
    launcher,
    welcomeMessage,
    suggestedQuestions,
    contact,
    features,
  };
}
