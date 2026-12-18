// Real Hindsight Cloud adapter — the ONLY module allowed to talk to Hindsight.
// Implements the agent's HindsightClient contract over the official HTTP API:
//   RETAIN  -> POST /v1/default/banks/{bank}/memories   (document_id upsert = dedup)
//   RECALL  -> POST /v1/default/banks/{bank}/recall
//   REFLECT -> POST /v1/default/banks/{bank}/reflect
// Credentials come from server-side env vars only and are never logged.
// Connection state is 'connected' ONLY after a verified /health + /stats check.

import type { HistoricalExperience, WarningType } from "./agent/types.ts";

export type HindsightMode = "connected" | "configuration_required" | "unavailable";

// Health/stats/recall are fast; retain and reflect run LLM extraction/reasoning on the
// self-hosted server (measured 80s+ on first retain with a local Ollama model), so they
// need a long limit. The free trycloudflare tunnel drops connections at ~100s regardless.
const FAST_TIMEOUT_MS = 15_000;
const LLM_TIMEOUT_MS = 95_000;

export interface HindsightConfig {
  baseUrl: string;
  /** Optional: self-hosted Hindsight OSS runs without auth by default. When set, it is sent as a Bearer token. */
  apiKey: string;
  bankId: string;
}

export function getHindsightConfig(): HindsightConfig | null {
  const baseUrl = Deno.env.get("HINDSIGHT_BASE_URL");
  const apiKey = Deno.env.get("HINDSIGHT_API_KEY");
  const bankId = Deno.env.get("HINDSIGHT_BANK_ID");
  // API key is optional (self-hosted OSS has no auth by default); base URL and bank are required.
  if (!baseUrl || !bankId) return null;
  // Guard against placeholder or malformed values (e.g. the var name saved as its own value).
  // Values are trimmed: a trailing newline or space in a saved secret causes auth failures.
  const cleanBase = baseUrl.trim().replace(/\/$/, "");
  if (!/^https?:\/\//.test(cleanBase)) return null;
  return { baseUrl: cleanBase, apiKey: apiKey ? apiKey.trim() : "", bankId: bankId.trim() };
}

/** Per-variable presence/shape check. Reports booleans only — never values. */
export function getHindsightDiagnostics(): Record<string, unknown> {
  const baseUrl = Deno.env.get("HINDSIGHT_BASE_URL");
  const apiKey = Deno.env.get("HINDSIGHT_API_KEY");
  const bankId = Deno.env.get("HINDSIGHT_BANK_ID");
  const isPlaceholder = (v: string | undefined, name: string) => v === name;
  const isMissing = (v: string | undefined) => v === undefined || v === null || v === "";
  return {
    HINDSIGHT_BASE_URL: {
      present: !isMissing(baseUrl) && !isPlaceholder(baseUrl, "HINDSIGHT_BASE_URL"),
      missing: isMissing(baseUrl),
      placeholder_detected: isPlaceholder(baseUrl, "HINDSIGHT_BASE_URL"),
      is_http_url: baseUrl ? /^https?:\/\//.test(baseUrl) : false,
    },
    HINDSIGHT_API_KEY: { present: !isMissing(apiKey) && !isPlaceholder(apiKey, "HINDSIGHT_API_KEY"), missing: isMissing(apiKey), placeholder_detected: isPlaceholder(apiKey, "HINDSIGHT_API_KEY"), required: false },
    HINDSIGHT_BANK_ID: { present: !isMissing(bankId) && !isPlaceholder(bankId, "HINDSIGHT_BANK_ID"), missing: isMissing(bankId), placeholder_detected: isPlaceholder(bankId, "HINDSIGHT_BANK_ID") },
  };
}

export function getHindsightMode(): HindsightMode {
  return getHindsightConfig() ? "unavailable" : "configuration_required";
}

async function hindsightFetch(
  cfg: HindsightConfig,
  path: string,
  init: RequestInit = {},
  timeoutMs = FAST_TIMEOUT_MS,
): Promise<Response> {
  return await fetch(`${cfg.baseUrl}${path}`, {
    ...init,
    headers: {
      // Only send auth when a key is configured; local OSS deployments run unauthenticated.
      ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

interface BankStats {
  fact_count?: number;
  last_write_at?: string | null;
}

/** Verified connectivity: health check must pass AND the bank must be reachable. */
export async function checkHindsightConnection(
  cfg: HindsightConfig,
): Promise<{ ok: true; stats: BankStats } | { ok: false; error: string }> {
  try {
    const health = await hindsightFetch(cfg, "/health");
    if (!health.ok) return { ok: false, error: `Health check failed (${health.status})` };
    let statsRes = await hindsightFetch(cfg, `/v1/default/banks/${cfg.bankId}/stats`);
    if (statsRes.status === 404) {
      // First contact with this bank: create it (PUT is the correct verb), then re-check.
      const create = await hindsightFetch(cfg, `/v1/default/banks/${cfg.bankId}`, {
        method: "PUT",
        body: JSON.stringify({
          name: "COLDTRACE",
          reflect_mission:
            "You assist cold-chain maintenance operators by comparing current equipment incidents against verified historical interventions.",
        }),
      });
      if (!create.ok && create.status !== 409) {
        return { ok: false, error: `Bank create failed (${create.status})` };
      }
      statsRes = await hindsightFetch(cfg, `/v1/default/banks/${cfg.bankId}/stats`);
    }
    if (!statsRes.ok) {
      // Include the service's own error text (never contains credentials) for diagnosis.
      const detail = (await statsRes.text().catch(() => "")).slice(0, 300);
      return { ok: false, error: `Bank stats failed (${statsRes.status})${detail ? `: ${detail}` : ""}` };
    }
    const stats = (await statsRes.json()) as BankStats;
    return { ok: true, stats };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Connection failed" };
  }
}

// ---- RETAIN ----
// Experience payload is embedded as a machine-readable marker line plus a
// human-readable summary, so recall can reconstruct exact fields even if
// extraction reformats the prose.

const MARKER = "COLDTRACE-EXPERIENCE ";

function experienceToDocument(exp: HistoricalExperience, equipmentCode: string): string {
  const payload = {
    incidentCode: exp.id,
    incidentSummary: exp.incidentSummary,
    warningTypes: exp.warningTypes,
    intervention: exp.intervention,
    recordedAt: exp.recordedAt,
  };
  return [
    MARKER + JSON.stringify(payload),
    `Summary: incident ${exp.id} on equipment ${equipmentCode}: ${exp.incidentSummary}`,
    `Intervention: ${exp.intervention.action}`,
    `Outcome: ${exp.intervention.outcome}`,
    exp.intervention.notes ? `Outcome notes: ${exp.intervention.notes}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Retain one verified experience. Idempotent per documentId (Hindsight upsert). */
export async function hindsightRetain(
  cfg: HindsightConfig,
  experience: HistoricalExperience,
  equipmentCode: string,
  documentId: string,
): Promise<{ ok: true; documentId: string } | { ok: false; error: string }> {
  try {
    const tags = [
      "coldtrace",
      `equipment:${equipmentCode}`,
      ...experience.warningTypes.map((t) => `warning:${t}`),
      `outcome:${experience.intervention.outcome}`,
    ];
    const res = await hindsightFetch(cfg, `/v1/default/banks/${cfg.bankId}/memories`, {
      method: "POST",
      body: JSON.stringify({
        items: [
          {
            content: experienceToDocument(experience, equipmentCode),
            context: "COLDTRACE verified maintenance outcome",
            document_id: documentId,
            tags,
          },
        ],
      }),
      // Retain runs LLM fact extraction server-side; keep under the tunnel's ~100s cap.
    }, LLM_TIMEOUT_MS);
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      return { ok: false, error: `Retain failed (${res.status})${detail ? `: ${detail}` : ""}` };
    }
    return { ok: true, documentId };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Retain failed" };
  }
}

// ---- RECALL ----

interface RecallResult {
  id: string;
  text: string;
  context?: string;
  tags?: string[];
  occurred_start?: string | null;
  occurred_end?: string | null;
}

function parseExperience(r: RecallResult): HistoricalExperience | null {
  const markerIdx = r.text.indexOf(MARKER);
  if (markerIdx >= 0) {
    const jsonStart = r.text.indexOf("{", markerIdx);
    const jsonEnd = r.text.indexOf("}", jsonStart);
    if (jsonStart >= 0 && jsonEnd > jsonStart) {
      try {
        const payload = JSON.parse(r.text.slice(jsonStart, jsonEnd + 1)) as {
          incidentCode: string;
          incidentSummary: string;
          warningTypes: WarningType[];
          intervention: HistoricalExperience["intervention"];
          recordedAt: string;
        };
        return {
          id: payload.incidentCode,
          incidentSummary: payload.incidentSummary,
          warningTypes: payload.warningTypes,
          intervention: payload.intervention,
          similarity: 1,
          recordedAt: payload.recordedAt,
        };
      } catch {
        // fall through to tag-based reconstruction
      }
    }
  }
  const warningTypes = (r.tags ?? [])
    .filter((t) => t.startsWith("warning:"))
    .map((t) => t.slice("warning:".length)) as WarningType[];
  if (warningTypes.length === 0) return null;
  const outcomeTag = (r.tags ?? []).find((t) => t.startsWith("outcome:"));
  const outcome = (outcomeTag?.slice("outcome:".length) ?? "partially_resolved") as
    | "resolved"
    | "partially_resolved"
    | "failed";
  const actionMatch = r.text.match(/Intervention: (.*)/);
  return {
    id: r.id,
    incidentSummary: r.text.replace(MARKER, "").slice(0, 200),
    warningTypes,
    intervention: {
      action: actionMatch?.[1]?.split("\n")[0] ?? "See retained memory for details",
      outcome,
      notes: r.context || undefined,
    },
    similarity: 1,
    recordedAt: r.occurred_start ?? new Date().toISOString(),
  };
}

/** Retrieve similar verified experiences for the current warning pattern. */
export async function hindsightRecall(
  cfg: HindsightConfig,
  query: { warningTypes: WarningType[]; equipmentCode?: string },
  limit = 5,
): Promise<{ ok: true; experiences: HistoricalExperience[] } | { ok: false; error: string }> {
  try {
    const res = await hindsightFetch(cfg, `/v1/default/banks/${cfg.bankId}/memories/recall`, {
      method: "POST",
      body: JSON.stringify({
        query:
          `Cold storage equipment incident with warning types ` +
          `${query.warningTypes.join(", ")}` +
          (query.equipmentCode ? ` on equipment ${query.equipmentCode}` : ""),
        types: ["experience", "world"],
        max_tokens: 2048,
        tags: ["coldtrace"],
        tags_match: "any",
      }),
    }, LLM_TIMEOUT_MS);
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      return { ok: false, error: `Recall failed (${res.status})${detail ? `: ${detail}` : ""}` };
    }
    const body = (await res.json()) as { results?: RecallResult[] };
    const experiences = (body.results ?? [])
      .map(parseExperience)
      .filter((e): e is HistoricalExperience => e !== null)
      .slice(0, limit);
    return { ok: true, experiences };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Recall failed" };
  }
}

// ---- REFLECT ----

export interface ReflectOutput {
  ok: true;
  text: string;
  evidence: Array<{ id: string; text: string; type: string }>;
}

/** Evidence-based comparison of the current incident against retained memory. */
export async function hindsightReflect(
  cfg: HindsightConfig,
  query: string,
): Promise<ReflectOutput | { ok: false; error: string }> {
  try {
    const res = await hindsightFetch(cfg, `/v1/default/banks/${cfg.bankId}/reflect`, {
      method: "POST",
      body: JSON.stringify({
        query:
          `${query}\nCompare this incident against retained verified interventions. ` +
          `State clearly which past interventions succeeded or failed and why, and flag any uncertainty. Never invent incidents.`,
        budget: "low",
        max_tokens: 512,
        include: { facts: {} },
      }),
    }, LLM_TIMEOUT_MS);
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      return { ok: false, error: `Reflect failed (${res.status})${detail ? `: ${detail}` : ""}` };
    }
    const body = (await res.json()) as {
      text: string;
      based_on?: { memories?: Array<{ id: string; text: string; type: string }> };
    };
    return {
      ok: true,
      text: body.text,
      evidence: (body.based_on?.memories ?? []).map((m) => ({
        id: m.id,
        text: m.text,
        type: m.type,
      })),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Reflect failed" };
  }
}
