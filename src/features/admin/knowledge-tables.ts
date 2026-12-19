/**
 * Editable knowledge tables for the admin panel. Forms, validation and SQL column lists are
 * all derived from this one description, so only whitelisted columns can ever be written.
 */
import { z } from "zod";

export type FieldType =
  | "text"
  | "textarea"
  | "markdown"
  | "number"
  | "int"
  | "date"
  | "datetime"
  | "select"
  | "url"
  | "tags"
  | "unit_ref";

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: readonly string[];
  help?: string;
  /** Default for new rows: a literal, or "today"/"now". */
  defaultValue?: string;
  /** Show in the row list. */
  list?: boolean;
  width?: "full" | "half" | "third";
}

export interface TableDef {
  key: string;
  table: string;
  title: string;
  description: string;
  scopes: readonly ("company" | "project")[];
  fields: readonly FieldDef[];
  orderBy: string;
  /** Exactly one row per version (profiles). */
  single?: boolean;
}

const VERIFICATION = ["verified", "unverified", "expired", "conflicting"] as const;
const verificationField: FieldDef = {
  name: "verification_status",
  label: "Verification",
  type: "select",
  options: VERIFICATION,
  defaultValue: "verified",
  help: "Only 'verified' prices and availability are shown to customers as facts.",
  width: "third",
};

export const PROJECT_PROFILE: TableDef = {
  key: "profile",
  table: "project_profiles",
  title: "Project details",
  description: "Name, location, status and legal details. Shown to the chatbot as facts.",
  scopes: ["project"],
  single: true,
  orderBy: "created_at",
  fields: [
    { name: "official_name", label: "Official name", type: "text", required: true, width: "half" },
    {
      name: "category",
      label: "Category",
      type: "select",
      options: ["residential", "commercial", "mixed_use"],
      width: "third",
    },
    {
      name: "status",
      label: "Project status",
      type: "select",
      options: ["upcoming", "ongoing", "completed", "unknown"],
      defaultValue: "unknown",
      width: "third",
    },
    {
      name: "property_types",
      label: "Property types",
      type: "tags",
      help: "Comma separated, e.g. plots, villas, shops",
      width: "half",
    },
    { name: "summary_md", label: "Short summary", type: "textarea", width: "full" },
    { name: "location_text", label: "Locality", type: "text", width: "third" },
    { name: "city", label: "City", type: "text", width: "third" },
    { name: "district", label: "District", type: "text", width: "third" },
    { name: "state", label: "State", type: "text", width: "third" },
    { name: "address", label: "Address", type: "text", width: "full" },
    { name: "latitude", label: "Latitude", type: "number", width: "third" },
    { name: "longitude", label: "Longitude", type: "number", width: "third" },
    { name: "total_area", label: "Total area", type: "number", width: "third" },
    {
      name: "total_area_unit",
      label: "Area unit",
      type: "select",
      options: ["sqft", "sqm", "sqyd", "acre", "hectare"],
      width: "third",
    },
    { name: "total_units", label: "Total units", type: "int", width: "third" },
    { name: "rera_registration_number", label: "RERA number", type: "text", width: "third" },
    { name: "rera_source_url", label: "RERA page (https)", type: "url", width: "half" },
    {
      name: "rera_verification_status",
      label: "RERA verification",
      type: "select",
      options: VERIFICATION,
      defaultValue: "verified",
      width: "third",
    },
    {
      name: "construction_status_text",
      label: "Construction status (approved wording)",
      type: "text",
      width: "half",
    },
    {
      name: "possession_info",
      label: "Possession (approved wording only)",
      type: "text",
      help: "Never a promise. Leave empty if not approved for publication.",
      width: "half",
    },
    { ...verificationField, help: "Overall status of these details." },
  ],
};

export const COMPANY_PROFILE: TableDef = {
  key: "profile",
  table: "company_profile",
  title: "Company details",
  description:
    "Shown to the chatbot on every answer; phone and email are used for contact replies.",
  scopes: ["company"],
  single: true,
  orderBy: "created_at",
  fields: [
    { name: "display_name", label: "Display name", type: "text", required: true, width: "half" },
    { name: "legal_name", label: "Legal name", type: "text", width: "half" },
    { name: "summary_md", label: "About the company", type: "textarea", width: "full" },
    { name: "founded_year", label: "Founded (year)", type: "int", width: "third" },
    { name: "phone", label: "Phone", type: "text", width: "third" },
    { name: "email", label: "Email", type: "text", width: "third" },
    { name: "headquarters_address", label: "Head office address", type: "text", width: "full" },
    { name: "website_url", label: "Website (https)", type: "url", width: "half" },
    verificationField,
  ],
};

export const UNIT_TYPES: TableDef = {
  key: "units",
  table: "project_unit_types",
  title: "Unit types / configurations",
  description: "Plots, villas, flats, shops… Keep the measurement types separate.",
  scopes: ["project"],
  orderBy: "bedrooms nulls first, label",
  fields: [
    { name: "label", label: "Label", type: "text", required: true, list: true, width: "half" },
    {
      name: "unit_category",
      label: "Category",
      type: "select",
      required: true,
      options: [
        "plot",
        "villa",
        "bungalow",
        "row_house",
        "apartment",
        "shop",
        "office",
        "showroom",
        "other",
      ],
      list: true,
      width: "third",
    },
    { name: "bedrooms", label: "Bedrooms (BHK)", type: "int", list: true, width: "third" },
    { name: "plot_area", label: "Plot area", type: "number", list: true, width: "third" },
    { name: "construction_area", label: "Construction area", type: "number", width: "third" },
    { name: "carpet_area", label: "Carpet area", type: "number", list: true, width: "third" },
    { name: "built_up_area", label: "Built-up area", type: "number", width: "third" },
    { name: "super_built_up_area", label: "Super built-up area", type: "number", width: "third" },
    {
      name: "area_unit",
      label: "Area unit",
      type: "select",
      options: ["sqft", "sqm", "sqyd", "acre"],
      defaultValue: "sqft",
      list: true,
      width: "third",
    },
    { name: "orientation", label: "Facing / orientation", type: "text", width: "third" },
    { name: "notes", label: "Notes", type: "text", width: "full" },
    verificationField,
  ],
};

export const PRICING: TableDef = {
  key: "pricing",
  table: "project_pricing",
  title: "Pricing",
  description:
    "Only VERIFIED prices that are valid today are shared. Expired or unverified prices are never quoted.",
  scopes: ["project"],
  orderBy: "effective_from desc",
  fields: [
    {
      name: "unit_type_id",
      label: "Unit type",
      type: "unit_ref",
      help: "Empty = applies to all units",
      list: true,
      width: "half",
    },
    {
      name: "price_basis",
      label: "Basis",
      type: "select",
      required: true,
      options: ["total", "per_sqft", "per_sqm", "per_sqyd"],
      defaultValue: "total",
      list: true,
      width: "third",
    },
    { name: "price_min_inr", label: "Min price (₹)", type: "number", list: true, width: "third" },
    { name: "price_max_inr", label: "Max price (₹)", type: "number", list: true, width: "third" },
    {
      name: "effective_from",
      label: "Effective from",
      type: "date",
      required: true,
      defaultValue: "today",
      list: true,
      width: "third",
    },
    { name: "valid_until", label: "Valid until", type: "date", list: true, width: "third" },
    { name: "inclusions_note", label: "Inclusions / notes", type: "text", width: "full" },
    { ...verificationField, list: true },
  ],
};

export const AVAILABILITY: TableDef = {
  key: "availability",
  table: "project_availability",
  title: "Availability",
  description: "Only verified, unexpired availability is shared.",
  scopes: ["project"],
  orderBy: "as_of desc",
  fields: [
    { name: "unit_type_id", label: "Unit type", type: "unit_ref", list: true, width: "half" },
    {
      name: "availability",
      label: "Availability",
      type: "select",
      required: true,
      options: ["available", "limited", "sold_out", "not_released", "unknown"],
      list: true,
      width: "third",
    },
    { name: "units_available", label: "Units available", type: "int", list: true, width: "third" },
    {
      name: "as_of",
      label: "As of",
      type: "datetime",
      required: true,
      defaultValue: "now",
      list: true,
      width: "third",
    },
    { name: "valid_until", label: "Valid until", type: "datetime", width: "third" },
    { ...verificationField, list: true },
  ],
};

export const AMENITIES: TableDef = {
  key: "amenities",
  table: "project_amenities",
  title: "Amenities & infrastructure",
  description: "Planned amenities are never described as completed.",
  scopes: ["project"],
  orderBy: "kind, name",
  fields: [
    { name: "name", label: "Name", type: "text", required: true, list: true, width: "half" },
    {
      name: "kind",
      label: "Kind",
      type: "select",
      required: true,
      options: ["amenity", "infrastructure"],
      defaultValue: "amenity",
      list: true,
      width: "third",
    },
    {
      name: "status",
      label: "Status",
      type: "select",
      required: true,
      options: ["operational", "completed", "under_construction", "planned", "unverified"],
      defaultValue: "operational",
      list: true,
      width: "third",
    },
    { name: "category", label: "Category", type: "text", width: "third" },
    { name: "description", label: "Description", type: "text", width: "full" },
    verificationField,
  ],
};

export const CONNECTIVITY: TableDef = {
  key: "connectivity",
  table: "project_connectivity",
  title: "Nearby places & distances",
  description: "Distances are shared only as entered; mark how they were measured.",
  scopes: ["project"],
  orderBy: "distance_km nulls last",
  fields: [
    { name: "place_name", label: "Place", type: "text", required: true, list: true, width: "half" },
    {
      name: "place_type",
      label: "Type",
      type: "select",
      required: true,
      options: [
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
      ],
      list: true,
      width: "third",
    },
    { name: "distance_km", label: "Distance (km)", type: "number", list: true, width: "third" },
    { name: "travel_time_minutes", label: "Travel time (min)", type: "int", width: "third" },
    {
      name: "measurement_method",
      label: "Measured by",
      type: "select",
      required: true,
      options: ["road", "straight_line", "unknown"],
      defaultValue: "road",
      width: "third",
    },
    { ...verificationField, list: true },
  ],
};

export const LINKS: TableDef = {
  key: "links",
  table: "project_links",
  title: "Links (brochure, map, virtual tour…)",
  description: "The chatbot only shares links listed here (https only).",
  scopes: ["company", "project"],
  orderBy: "link_type, label",
  fields: [
    { name: "label", label: "Label", type: "text", required: true, list: true, width: "half" },
    {
      name: "link_type",
      label: "Type",
      type: "select",
      required: true,
      options: [
        "brochure",
        "interactive_map",
        "virtual_tour",
        "google_maps",
        "website",
        "rera",
        "image",
        "video",
        "other",
      ],
      list: true,
      width: "third",
    },
    { name: "url", label: "URL (https)", type: "url", required: true, list: true, width: "full" },
  ],
};

export const FAQS: TableDef = {
  key: "faqs",
  table: "faqs",
  title: "FAQs (approved answers)",
  description:
    "When a customer asks (almost) the same question, this answer is sent directly — no AI cost. Similar questions use it as a trusted source.",
  scopes: ["company", "project"],
  orderBy: "created_at",
  fields: [
    {
      name: "question",
      label: "Question",
      type: "text",
      required: true,
      list: true,
      width: "full",
    },
    {
      name: "answer_md",
      label: "Answer",
      type: "markdown",
      required: true,
      list: true,
      width: "full",
    },
    {
      name: "language",
      label: "Language",
      type: "select",
      required: true,
      options: ["en", "hi", "hinglish"],
      defaultValue: "en",
      width: "third",
    },
    { name: "tags", label: "Tags", type: "tags", width: "half" },
  ],
};

export const DOCUMENTS: TableDef = {
  key: "documents",
  table: "knowledge_documents",
  title: "Descriptive content (searchable)",
  description:
    "Longer Markdown text (overview, specifications, policies, payment process). Split into searchable passages automatically when saved.",
  scopes: ["company", "project"],
  orderBy: "created_at",
  fields: [
    { name: "title", label: "Title", type: "text", required: true, list: true, width: "half" },
    {
      name: "doc_type",
      label: "Type",
      type: "select",
      required: true,
      options: ["description", "policy", "sales_process", "support", "brochure", "other"],
      defaultValue: "description",
      list: true,
      width: "third",
    },
    {
      name: "language",
      label: "Language",
      type: "select",
      required: true,
      options: ["en", "hi", "hinglish"],
      defaultValue: "en",
      width: "third",
    },
    {
      name: "content_md",
      label: "Content (Markdown)",
      type: "markdown",
      required: true,
      width: "full",
    },
  ],
};

export const SECTION_TABLES: readonly TableDef[] = [
  UNIT_TYPES,
  PRICING,
  AVAILABILITY,
  AMENITIES,
  CONNECTIVITY,
  LINKS,
  FAQS,
  DOCUMENTS,
];

export function tablesFor(scope: "company" | "project"): readonly TableDef[] {
  return [scope === "company" ? COMPANY_PROFILE : PROJECT_PROFILE, ...SECTION_TABLES].filter((t) =>
    t.scopes.includes(scope),
  );
}

export function findTable(scope: "company" | "project", key: string): TableDef | undefined {
  return tablesFor(scope).find((t) => t.key === key);
}

export type RowValues = Record<string, string | number | string[] | null>;

/** Convert submitted form text into typed column values. Throws a readable Error on bad input. */
export function parseRow(def: TableDef, form: FormData): RowValues {
  const out: RowValues = {};
  const problems: string[] = [];
  for (const f of def.fields) {
    const raw = String(form.get(f.name) ?? "").trim();
    if (!raw) {
      if (f.required) problems.push(`${f.label} is required`);
      out[f.name] = f.type === "tags" ? [] : null;
      continue;
    }
    switch (f.type) {
      case "number": {
        const n = Number(raw.replace(/,/g, ""));
        if (!Number.isFinite(n)) problems.push(`${f.label} must be a number`);
        out[f.name] = n;
        break;
      }
      case "int": {
        const n = Number(raw.replace(/,/g, ""));
        if (!Number.isInteger(n)) problems.push(`${f.label} must be a whole number`);
        out[f.name] = n;
        break;
      }
      case "date":
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) problems.push(`${f.label} must be a date`);
        out[f.name] = raw;
        break;
      case "datetime": {
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) problems.push(`${f.label} must be a date and time`);
        else out[f.name] = d.toISOString();
        break;
      }
      case "select":
        if (!f.options?.includes(raw)) problems.push(`${f.label} has an invalid value`);
        out[f.name] = raw;
        break;
      case "url":
        if (!z.url({ protocol: /^https$/ }).safeParse(raw).success)
          problems.push(`${f.label} must be an https:// link`);
        out[f.name] = raw;
        break;
      case "tags":
        out[f.name] = raw
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 30);
        break;
      case "unit_ref":
        if (!/^[0-9a-f-]{36}$/i.test(raw)) problems.push(`${f.label} is invalid`);
        out[f.name] = raw;
        break;
      default:
        if (raw.length > (f.type === "markdown" ? 100_000 : 5000))
          problems.push(`${f.label} is too long`);
        out[f.name] = raw;
    }
  }
  if (problems.length) throw new Error(problems.join("; "));
  return out;
}

/** Initial form value for a field (existing row value or default). */
export function fieldValue(f: FieldDef, row: Record<string, unknown> | null): string {
  const v = row?.[f.name];
  if (v === null || v === undefined) {
    if (row) return "";
    if (f.defaultValue === "today") return new Date().toISOString().slice(0, 10);
    if (f.defaultValue === "now") return new Date().toISOString().slice(0, 16);
    return f.defaultValue ?? "";
  }
  if (Array.isArray(v)) return v.join(", ");
  if (v instanceof Date) {
    return f.type === "date" ? v.toISOString().slice(0, 10) : v.toISOString().slice(0, 16);
  }
  if (f.type === "datetime" && typeof v === "string") return v.slice(0, 16);
  if (f.type === "date" && typeof v === "string") return v.slice(0, 10);
  return String(v);
}
