/**
 * Schemas for the knowledge-base preparation files (knowledge-base/**).
 *
 * These files are for preparation, controlled import and documentation. After import and
 * publication, PostgreSQL is the source of truth. Unknown facts must be `null` and marked
 * unverified. Never fill a field with a guess.
 *
 * JSON Schema copies for editors are generated into knowledge-base/schemas by `pnpm kb:schemas`.
 */
import { z } from "zod";

export const KB_SCHEMA_VERSION = 1;

const nullableText = z.string().trim().min(1).nullable();
const httpsUrl = z.url({ protocol: /^https$/ });
const isoDate = z.iso.date();
const isoDateTime = z.iso.datetime({ offset: true });
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const verificationStatusSchema = z.enum([
  "unverified",
  "verified",
  "expired",
  "conflicting",
]);
export const languageSchema = z.enum(["en", "hi", "hinglish"]);
export const areaUnitSchema = z.enum(["sqft", "sqm", "sqyd", "acre"]);

export const knowledgeMetaSchema = z
  .object({
    /**
     * preliminary = website-derived development knowledge (local testing only);
     * approved = management-approved knowledge (e.g. imported from the approved DOCX).
     */
    knowledgeTier: z.enum(["preliminary", "approved"]),
    sourceType: z.enum(["website", "document", "admin_entry", "project_brief", "template"]),
    sourceUrls: z.array(httpsUrl),
    sourceDocument: nullableText,
    extractedAt: isoDateTime.nullable(),
    lastVerifiedAt: isoDateTime.nullable(),
    verifiedBy: nullableText,
    effectiveFrom: isoDate.nullable(),
    expiresAt: isoDate.nullable(),
    version: z.number().int().positive(),
    publicationStatus: z.enum(["draft", "in_review", "published"]),
    approvalStatus: z.enum(["pending", "approved", "rejected"]),
    approvedBy: nullableText,
    notes: z.string().nullable(),
  })
  .strict()
  .refine((m) => m.approvalStatus !== "approved" || m.approvedBy !== null, {
    message: "approvedBy is required when approvalStatus is 'approved'",
    path: ["approvedBy"],
  })
  .refine((m) => m.publicationStatus !== "published" || m.approvalStatus === "approved", {
    message: "only approved knowledge can be marked published",
    path: ["publicationStatus"],
  })
  .refine((m) => m.knowledgeTier !== "preliminary" || m.approvalStatus !== "approved", {
    message:
      "preliminary knowledge can never be marked approved; re-import it as approved knowledge",
    path: ["approvalStatus"],
  });

const withMeta = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object({
      $schema: z.string().optional(),
      schemaVersion: z.literal(KB_SCHEMA_VERSION),
      meta: knowledgeMetaSchema,
      ...shape,
    })
    .strict();

// --- Company -----------------------------------------------------------------
export const companyDetailsFileSchema = withMeta({
  company: z
    .object({
      displayName: z.string().min(1),
      legalName: nullableText,
      summary: nullableText,
      foundedYear: z.number().int().min(1900).max(2100).nullable(),
      headquartersAddress: nullableText,
      state: nullableText,
      websiteUrl: httpsUrl.nullable(),
      verificationStatus: verificationStatusSchema,
    })
    .strict(),
});

export const contactInformationFileSchema = withMeta({
  contacts: z.array(
    z
      .object({
        type: z.enum(["phone", "whatsapp", "email", "address", "website"]),
        label: z.string().min(1),
        value: z.string().min(1),
        department: z.enum(["sales", "support", "general", "careers"]).nullable(),
        projectSlug: slug.nullable(),
        verificationStatus: verificationStatusSchema,
      })
      .strict(),
  ),
});

export const faqsFileSchema = withMeta({
  faqs: z.array(
    z
      .object({
        id: slug,
        language: languageSchema,
        question: z.string().min(3),
        answer: z.string().min(1),
        tags: z.array(z.string()),
      })
      .strict(),
  ),
});

// --- Projects ----------------------------------------------------------------
export const projectFileSchema = withMeta({
  project: z
    .object({
      slug,
      officialName: z.string().min(1),
      /** Umbrella development this project belongs to (e.g. suncity), if any. */
      parentSlug: slug.nullable(),
      aliases: z.array(z.string().min(1)),
      alternativeSpellings: z.array(z.string().min(1)),
      category: z.enum(["residential", "commercial", "mixed_use"]).nullable(),
      propertyTypes: z.array(
        z.enum([
          "plot",
          "villa",
          "bungalow",
          "row_house",
          "apartment",
          "shop",
          "office",
          "showroom",
          "other",
        ]),
      ),
      status: z.enum(["upcoming", "ongoing", "completed", "unknown"]),
      summary: nullableText,
      location: z
        .object({
          locality: nullableText,
          address: nullableText,
          city: nullableText,
          district: nullableText,
          state: nullableText,
          latitude: z.number().min(-90).max(90).nullable(),
          longitude: z.number().min(-180).max(180).nullable(),
        })
        .strict(),
      totalArea: z
        .object({
          value: z.number().positive(),
          unit: z.enum(["sqft", "sqm", "sqyd", "acre", "hectare"]),
        })
        .strict()
        .nullable(),
      totalUnits: z.number().int().positive().nullable(),
      legal: z
        .object({
          reraRegistrationNumber: nullableText,
          reraSourceUrl: httpsUrl.nullable(),
          reraVerificationStatus: verificationStatusSchema,
          constructionStatus: nullableText,
          approvedPossessionInfo: nullableText,
          approvals: z.array(
            z.object({ name: z.string().min(1), reference: nullableText }).strict(),
          ),
          lastVerifiedAt: isoDateTime.nullable(),
        })
        .strict()
        .refine(
          (l) => l.reraVerificationStatus !== "verified" || l.reraRegistrationNumber !== null,
          {
            message: "a verified RERA status needs a registration number",
          },
        ),
      verificationStatus: verificationStatusSchema,
    })
    .strict(),
});

const amenityItem = z
  .object({
    name: z.string().min(1),
    category: nullableText,
    status: z.enum(["planned", "under_construction", "operational", "completed", "unverified"]),
    description: nullableText,
  })
  .strict();

export const amenitiesFileSchema = withMeta({ items: z.array(amenityItem) });
export const infrastructureFileSchema = withMeta({ items: z.array(amenityItem) });

export const connectivityFileSchema = withMeta({
  places: z.array(
    z
      .object({
        name: z.string().min(1),
        type: z.enum([
          "hospital",
          "school",
          "college",
          "shopping",
          "railway_station",
          "bus_stand",
          "airport",
          "major_road",
          "city",
          "other",
        ]),
        distanceKm: z.number().nonnegative().nullable(),
        travelTimeMinutes: z.number().int().nonnegative().nullable(),
        measurementMethod: z.enum(["road", "straight_line", "unknown"]),
        verificationStatus: verificationStatusSchema,
      })
      .strict()
      .refine((p) => p.verificationStatus !== "verified" || p.measurementMethod !== "unknown", {
        message: "a verified distance must state its measurement method",
      }),
  ),
});

export const unitTypesFileSchema = withMeta({
  unitTypes: z.array(
    z
      .object({
        id: slug,
        category: z.enum([
          "plot",
          "villa",
          "bungalow",
          "row_house",
          "apartment",
          "shop",
          "office",
          "showroom",
          "other",
        ]),
        label: z.string().min(1),
        bedrooms: z.number().int().min(0).max(20).nullable(),
        // Separate measurement types. Never derive one from another.
        plotArea: z.number().positive().nullable(),
        constructionArea: z.number().positive().nullable(),
        carpetArea: z.number().positive().nullable(),
        builtUpArea: z.number().positive().nullable(),
        superBuiltUpArea: z.number().positive().nullable(),
        areaUnit: areaUnitSchema.nullable(),
        orientation: nullableText,
        notes: nullableText,
        verificationStatus: verificationStatusSchema,
      })
      .strict()
      .refine(
        (u) =>
          u.areaUnit !== null ||
          [u.plotArea, u.constructionArea, u.carpetArea, u.builtUpArea, u.superBuiltUpArea].every(
            (a) => a === null,
          ),
        { message: "areaUnit is required when any area is given" },
      ),
  ),
});

export const linksFileSchema = withMeta({
  links: z.array(
    z
      .object({
        type: z.enum([
          "brochure",
          "interactive_map",
          "virtual_tour",
          "google_maps",
          "website",
          "rera",
          "image",
          "video",
          "other",
        ]),
        label: z.string().min(1),
        url: httpsUrl,
      })
      .strict(),
  ),
});

export const salesContactsFileSchema = contactInformationFileSchema;

// --- CSV files -----------------------------------------------------------------
const csvNumber = z
  .string()
  .transform((v) => (v.trim() === "" ? null : Number(v)))
  .pipe(z.number().positive().nullable());
const csvInt = z
  .string()
  .transform((v) => (v.trim() === "" ? null : Number(v)))
  .pipe(z.number().int().nonnegative().nullable());
const csvOptional = z.string().transform((v) => (v.trim() === "" ? null : v.trim()));

export const pricingCsvRowSchema = z
  .object({
    unit_type_id: slug,
    price_min_inr: csvNumber,
    price_max_inr: csvNumber,
    price_basis: z.enum(["total", "per_sqft", "per_sqm", "per_sqyd"]),
    inclusions_note: csvOptional,
    effective_from: isoDate,
    valid_until: csvOptional.pipe(isoDate.nullable()),
    verification_status: verificationStatusSchema,
    source_url: csvOptional.pipe(httpsUrl.nullable()),
  })
  .strict()
  .refine((r) => r.price_min_inr !== null || r.price_max_inr !== null, {
    message: "a price is required",
  })
  .refine(
    (r) =>
      r.price_min_inr === null || r.price_max_inr === null || r.price_max_inr >= r.price_min_inr,
    {
      message: "price_max_inr must be >= price_min_inr",
    },
  );

export const availabilityCsvRowSchema = z
  .object({
    unit_type_id: slug,
    availability: z.enum(["available", "limited", "sold_out", "not_released", "unknown"]),
    units_available: csvInt,
    as_of: isoDateTime,
    valid_until: csvOptional.pipe(isoDateTime.nullable()),
    verification_status: verificationStatusSchema,
    source_url: csvOptional.pipe(httpsUrl.nullable()),
  })
  .strict();

/** JSON file name -> schema. Used by the validator and the JSON Schema generator. */
export const JSON_FILE_SCHEMAS = {
  "company-details.json": companyDetailsFileSchema,
  "contact-information.json": contactInformationFileSchema,
  "company-faqs.json": faqsFileSchema,
  "sales-contacts.json": salesContactsFileSchema,
  "project.json": projectFileSchema,
  "amenities.json": amenitiesFileSchema,
  "infrastructure.json": infrastructureFileSchema,
  "connectivity.json": connectivityFileSchema,
  "unit-types.json": unitTypesFileSchema,
  "faqs.json": faqsFileSchema,
  "links.json": linksFileSchema,
} as const;

export const CSV_FILE_SCHEMAS = {
  "pricing.csv": pricingCsvRowSchema,
  "availability.csv": availabilityCsvRowSchema,
} as const;
