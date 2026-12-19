"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  endAdminSession,
  loadAdminProfile,
  requireAdmin,
  startAdminSession,
  verifySupabasePassword,
  type AdminArea,
  type AdminUser,
} from "@/features/admin/auth";
import {
  addLeadNote,
  addPrice,
  backfillCosts,
  LEAD_STATUSES,
  updateAdmin,
  updateGap,
  updateLeadStatus,
  updateVisitStatus,
  VISIT_STATUSES,
  type LeadStatus,
} from "@/features/admin/data";
import {
  addAlias,
  createProject,
  deleteAlias,
  deleteDocument,
  deleteRow,
  discardDraft,
  publishDraft,
  resolveScope,
  saveDocument,
  saveRow,
  setArchived,
  startDraft,
  type ScopeRef,
} from "@/features/admin/knowledge";
import { findTable, parseRow } from "@/features/admin/knowledge-tables";
import type { TransactionSql } from "@/lib/db/connect";
import { withAdminUser } from "@/lib/db/admin";
import { getAiModels } from "@/lib/ai/server";
import { rateLimit } from "@/lib/security/shared-rate-limit";

// ---- helpers ---------------------------------------------------------------------------------

const str = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

/** Only redirect back inside the admin panel. */
function backPath(form: FormData, fallback: string): string {
  const back = str(form, "back");
  return back.startsWith("/admin") && !back.startsWith("//") ? back : fallback;
}

function withFlash(path: string, kind: "ok" | "error", message: string): string {
  const url = new URL(path, "http://admin.local");
  url.searchParams.delete("ok");
  url.searchParams.delete("error");
  url.searchParams.set(kind, message.slice(0, 300));
  return `${url.pathname}${url.search}${url.hash}`;
}

function errorMessage(e: unknown): string {
  if (e instanceof Error) {
    // Postgres permission errors are expected for roles without access.
    if (/permission denied|insufficient_privilege|not authorised/i.test(e.message))
      return "You don't have permission to do that.";
    return e.message;
  }
  return "Something went wrong.";
}

/**
 * Authorise, run a database change as the signed-in admin, then return to the page with a
 * success or error message. Authorisation happens before anything else (server actions are
 * reachable by direct POST requests).
 */
async function act(
  form: FormData,
  area: AdminArea,
  fallback: string,
  fn: (tx: TransactionSql, admin: AdminUser) => Promise<string | void>,
): Promise<never> {
  const admin = await requireAdmin(area);
  const path = backPath(form, fallback);
  let target: string;
  try {
    const ok = await withAdminUser(admin.id, (tx) => fn(tx, admin));
    target = withFlash(path, "ok", ok ?? "Saved.");
  } catch (e) {
    target = withFlash(path, "error", errorMessage(e));
  }
  redirect(target);
}

async function scopeOrThrow(tx: TransactionSql, form: FormData): Promise<ScopeRef> {
  const ref = await resolveScope(tx, str(form, "scope"));
  if (!ref) throw new Error("Unknown project.");
  return ref;
}

// ---- sign in / out -----------------------------------------------------------------------------

export async function loginAction(form: FormData) {
  const email = str(form, "email").toLowerCase();
  const password = String(form.get("password") ?? "");
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const fail = (code: string) => redirect(`/admin/login?error=${code}`);

  if (!email || !password) fail("missing");
  if (!(await rateLimit(`admin-login:${ip}`, 8, 15 * 60_000)).ok) fail("rate_limited");

  let user: { id: string; email: string } | null = null;
  try {
    user = await verifySupabasePassword(email, password);
  } catch (e) {
    console.error("[admin login]", e instanceof Error ? e.message : e);
    fail("unavailable");
  }
  if (!user) fail("invalid");
  let profile: Awaited<ReturnType<typeof loadAdminProfile>> = null;
  try {
    profile = await withAdminUser(user!.id, (tx) => loadAdminProfile(tx, user!.id));
  } catch (e) {
    // A database/setup problem, not a missing role: say so (details only in the server log).
    console.error("[admin login] profile lookup failed:", e instanceof Error ? e.message : e);
    fail("db_error");
  }
  if (!profile) {
    console.warn(`[admin login] ${email} (${user!.id}) has no active admin_profiles row`);
    fail("not_admin");
  }
  await startAdminSession(user!.id, user!.email);
  redirect("/admin");
}

export async function logoutAction() {
  await endAdminSession();
  redirect("/admin/login");
}

// ---- knowledge -------------------------------------------------------------------------------

const KNOWLEDGE = "/admin/knowledge";

export async function startDraftAction(form: FormData) {
  return act(form, "knowledge", KNOWLEDGE, async (tx, admin) => {
    const ref = await scopeOrThrow(tx, form);
    const from = str(form, "fromVersionId") || undefined;
    await startDraft(tx, ref, admin.id, from);
    return from
      ? "Draft opened from the selected version. Review it, then publish."
      : "Draft opened. Customers keep seeing the published version until you publish.";
  });
}

export async function discardDraftAction(form: FormData) {
  return act(form, "knowledge", KNOWLEDGE, async (tx) => {
    const ref = await scopeOrThrow(tx, form);
    await discardDraft(tx, ref, str(form, "versionId"));
    return "Draft discarded.";
  });
}

export async function publishDraftAction(form: FormData) {
  return act(form, "knowledge", KNOWLEDGE, async (tx) => {
    const ref = await scopeOrThrow(tx, form);
    const { reembedded } = await publishDraft(tx, getAiModels(), ref, str(form, "versionId"));
    return `Published. The chatbot now uses this version${reembedded ? ` (${reembedded} passages re-indexed)` : ""}.`;
  });
}

export async function saveRowAction(form: FormData) {
  return act(form, "knowledge", KNOWLEDGE, async (tx) => {
    const ref = await scopeOrThrow(tx, form);
    const def = findTable(ref.type, str(form, "table"));
    if (!def) throw new Error("Unknown section.");
    const values = parseRow(def, form);
    const versionId = str(form, "versionId");
    const rowId = str(form, "rowId") || null;
    if (def.key === "documents") {
      await saveDocument(tx, getAiModels(), ref, versionId, rowId, values);
      return "Content saved and indexed for search.";
    }
    await saveRow(tx, ref, def, versionId, rowId, values);
    return `${def.title}: saved.`;
  });
}

export async function deleteRowAction(form: FormData) {
  return act(form, "knowledge", KNOWLEDGE, async (tx) => {
    const ref = await scopeOrThrow(tx, form);
    const def = findTable(ref.type, str(form, "table"));
    if (!def) throw new Error("Unknown section.");
    if (def.key === "documents")
      await deleteDocument(tx, ref, str(form, "versionId"), str(form, "rowId"));
    else await deleteRow(tx, ref, def, str(form, "versionId"), str(form, "rowId"));
    return "Deleted.";
  });
}

export async function createProjectAction(form: FormData) {
  const slug = str(form, "slug").toLowerCase();
  return act(form, "knowledge", KNOWLEDGE, async (tx, admin) => {
    const name = str(form, "name");
    if (!name) throw new Error("Project name is required.");
    await createProject(tx, admin.id, { slug, name, parentSlug: str(form, "parent") || null });
    return `Project created as a draft. Fill in the details and publish when ready.`;
  });
}

export async function archiveProjectAction(form: FormData) {
  return act(form, "knowledge", KNOWLEDGE, async (tx) => {
    const ref = await scopeOrThrow(tx, form);
    const archived = str(form, "archived") === "true";
    await setArchived(tx, ref, archived);
    return archived ? "Project hidden from the chatbot." : "Project visible to the chatbot again.";
  });
}

export async function addAliasAction(form: FormData) {
  return act(form, "knowledge", KNOWLEDGE, async (tx) => {
    const ref = await scopeOrThrow(tx, form);
    const kind = str(form, "kind");
    await addAlias(
      tx,
      ref,
      str(form, "alias"),
      (["alias", "misspelling", "abbreviation", "transliteration"].includes(kind)
        ? kind
        : "alias") as "alias",
    );
    return "Alternative name added (effective immediately).";
  });
}

export async function deleteAliasAction(form: FormData) {
  return act(form, "knowledge", KNOWLEDGE, async (tx) => {
    const ref = await scopeOrThrow(tx, form);
    await deleteAlias(tx, ref, str(form, "aliasId"));
    return "Alternative name removed.";
  });
}

// ---- knowledge gaps --------------------------------------------------------------------------

export async function updateGapAction(form: FormData) {
  return act(form, "knowledge", "/admin/gaps", async (tx) => {
    const status = str(form, "status");
    if (!["open", "resolved", "ignored"].includes(status)) throw new Error("Invalid status.");
    await updateGap(tx, str(form, "id"), status as "open", str(form, "note") || null);
    return status === "open" ? "Reopened." : `Marked as ${status}.`;
  });
}

// ---- leads -----------------------------------------------------------------------------------

export async function updateLeadStatusAction(form: FormData) {
  return act(form, "leads", "/admin/leads", async (tx) => {
    const status = str(form, "status") as LeadStatus;
    if (!LEAD_STATUSES.includes(status)) throw new Error("Invalid status.");
    await updateLeadStatus(tx, str(form, "id"), status);
    return "Lead updated.";
  });
}

export async function addLeadNoteAction(form: FormData) {
  return act(form, "leads", "/admin/leads", async (tx, admin) => {
    const note = str(form, "note");
    if (!note) throw new Error("Write a note first.");
    await addLeadNote(tx, str(form, "id"), admin.id, note.slice(0, 4000));
    return "Note added.";
  });
}

export async function updateVisitStatusAction(form: FormData) {
  return act(form, "leads", "/admin/leads", async (tx) => {
    const status = str(form, "status");
    if (!(VISIT_STATUSES as readonly string[]).includes(status)) throw new Error("Invalid status.");
    await updateVisitStatus(tx, str(form, "visitId"), status);
    return "Site visit updated.";
  });
}

// ---- usage & pricing ---------------------------------------------------------------------------

export async function addPriceAction(form: FormData) {
  return act(form, "pricing", "/admin/usage", async (tx) => {
    const n = (k: string, required = true) => {
      const raw = str(form, k);
      if (!raw && !required) return null;
      const v = Number(raw);
      if (!Number.isFinite(v) || v < 0) throw new Error(`${k} must be a positive number.`);
      return v;
    };
    const effectiveFrom = str(form, "effectiveFrom");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) throw new Error("Effective date is required.");
    const sourceUrl = str(form, "sourceUrl") || null;
    if (sourceUrl && !sourceUrl.startsWith("https://"))
      throw new Error("Source must be an https link.");
    await addPrice(tx, {
      provider: str(form, "provider"),
      modelId: str(form, "modelId"),
      input: n("input")!,
      output: n("output")!,
      cached: n("cached", false),
      effectiveFrom,
      sourceUrl,
    });
    const filled = await backfillCosts(tx);
    return `Price saved${filled ? `; ${filled} earlier calls now have cost estimates` : ""}.`;
  });
}

// ---- team ------------------------------------------------------------------------------------

export async function updateAdminAction(form: FormData) {
  return act(form, "team", "/admin/team", async (tx, admin) => {
    const userId = str(form, "userId");
    const role = str(form, "role");
    if (!["super_admin", "knowledge_manager", "sales", "analyst"].includes(role))
      throw new Error("Invalid role.");
    const active = str(form, "active") === "true";
    if (userId === admin.id && (!active || role !== "super_admin"))
      throw new Error("You cannot remove your own super admin access.");
    await updateAdmin(tx, userId, role, active);
    return "Team member updated.";
  });
}
