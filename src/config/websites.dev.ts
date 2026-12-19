/**
 * DEVELOPMENT SEED of website configurations.
 *
 * In live mode these records come from the `websites` table and are managed in the admin
 * dashboard (Phase 7). This file exists so the widget and embed page work locally before
 * Supabase is connected, and mirrors supabase/seed.sql.
 *
 * Nothing here is an approved company fact:
 *  - Colours are neutral placeholders (`isPlaceholder: true`) until official brand assets
 *    are supplied. Do not replace them with guessed brand colours.
 *  - Contact details are null until verified.
 *  - Project website domains are unknown, so those sites have no allowed origins and are
 *    inactive until an administrator configures them.
 */
import type { WebsiteConfig } from "@/features/websites/schema";

const placeholderBranding = {
  logoUrl: null,
  primaryColor: "#1F2937",
  primaryTextColor: "#FFFFFF",
  isPlaceholder: true,
} as const;

const nullContact = { phone: null, whatsapp: null, email: null } as const;

const defaultFeatures = { leadCapture: true, siteVisitRequests: true, feedback: true } as const;

const generalQuestions = [
  "Which projects do you have?",
  "Residential plots ke options batao",
  "How can I book a site visit?",
];

function projectSite(siteKey: string, name: string, projectSlug: string): WebsiteConfig {
  return {
    siteKey,
    name,
    defaultProjectSlug: projectSlug,
    displayName: `${name} Assistant`,
    branding: placeholderBranding,
    launcher: { position: "bottom-right", offsetX: 20, offsetY: 20, label: "Chat with us" },
    welcomeMessage: `Hello! I can help you with ${name} and other Mahavir Group projects.`,
    suggestedQuestions: [`Tell me about ${name}`, "How can I book a site visit?"],
    contact: nullContact,
    features: defaultFeatures,
    allowedOrigins: [],
    isActive: false,
    devOnly: false,
  };
}

export const DEV_WEBSITE_CONFIGS: readonly WebsiteConfig[] = [
  {
    siteKey: "mahavir-main",
    name: "Mahavir Group corporate website",
    defaultProjectSlug: null,
    displayName: "Mahavir Group Assistant",
    branding: placeholderBranding,
    launcher: { position: "bottom-right", offsetX: 20, offsetY: 20, label: "Chat with us" },
    welcomeMessage:
      "Hello! I am Mahavir Group's virtual assistant. Ask me about our projects, site visits or anything else about the company.",
    suggestedQuestions: generalQuestions,
    contact: nullContact,
    features: defaultFeatures,
    // Temporary test origins (ezauction.online) alongside mahavirgroupindia.com; remove before final launch.
    allowedOrigins: [
      "https://mahavirgroupindia.com",
      "https://www.mahavirgroupindia.com",
      "https://www.ezauction.online",
      "https://ezauction.online",
    ],
    isActive: true,
    devOnly: false,
  },
  projectSite("mangalam-city", "Mangalam City", "mangalam-city"),
  projectSite("bhaavbhumi", "Bhaavbhumi", "bhaavbhumi"),
  projectSite("suncity", "Suncity", "suncity"),
  projectSite("durg-trade-centre", "Durg Trade Centre", "durg-trade-centre"),
  projectSite("city-centre", "City Centre", "city-centre"),
  projectSite("mahavir-trade-centre", "Mahavir Trade Centre", "mahavir-trade-centre"),
  {
    siteKey: "demo-local",
    name: "Local demo host website",
    defaultProjectSlug: null,
    displayName: "Mahavir Group Assistant (Demo)",
    branding: placeholderBranding,
    launcher: { position: "bottom-right", offsetX: 20, offsetY: 96, label: "Chat with us" },
    welcomeMessage: "Hello! This is the local integration demo running in mock mode.",
    suggestedQuestions: generalQuestions,
    contact: nullContact,
    features: defaultFeatures,
    allowedOrigins: ["http://localhost:4000", "http://127.0.0.1:4000"],
    isActive: true,
    devOnly: true,
  },
];
