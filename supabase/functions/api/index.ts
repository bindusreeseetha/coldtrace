// COLDTRACE api server function — force redeploy marker 2026-12-17.
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { analyzeColdtrace } from "./agent/adapters/analyzeColdtrace.ts";
import { mapAnomalyType } from "./agent/adapters/coldtrace.ts";import type { HistoricalExperience } from "./agent/types.ts";
import {
  getHindsightConfig,
  getHindsightDiagnostics,
  checkHindsightConnection,
  hindsightRetain,
  hindsightRecall,
  hindsightReflect,
  type HindsightConfig,
} from "./hindsight.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function ok(data: unknown, message = "Operation completed") {
  return json({ success: true, data, message });
}

function fail(code: string, message: string, status = 400) {
  return json({ success: false, error: { code, message } }, status);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api/, "").replace(/\/$/, "");
    const method = req.method;

    // ---------- helper queries ----------
    async function getEquipmentByCode(code: string) {
      const { data, error } = await supabase.from("equipment").select("*").eq("code", code).maybeSingle();
      if (error) throw error;
      return data;
    }

    async function logAudit(actor: string, action: string, entity: string, entity_id?: string, details?: unknown) {
      await supabase.from("audit_logs").insert({ actor, action, entity, entity_id, details: details ?? null });
    }

    async function addEvent(incidentId: string, stage: string, description: string, actor = "system") {
      await supabase.from("incident_events").insert({ incident_id: incidentId, stage, description, actor });
    }

    async function getSession() {
      const { data } = await supabase.from("simulation_sessions").select("*").order("started_at", { ascending: false }).limit(1).maybeSingle();
      return data;
    }

    // ---------- Hindsight (real memory service) ----------
    // 'connected' only after a verified live health + bank check; result cached briefly so
    // ticks stay fast. Any Hindsight failure degrades to local demo memory and never breaks
    // monitoring, detection or recommendations.
    let hindsightCache: { at: number; live: HindsightConfig | null; error?: string; stats?: Record<string, unknown> } | null = null;
    async function liveHindsight(): Promise<{ cfg: HindsightConfig | null; error?: string; stats?: Record<string, unknown> }> {
      const cfg = getHindsightConfig();
      if (!cfg) return { cfg: null };
      const now = Date.now();
      if (hindsightCache && now - hindsightCache.at < 60_000) {
        return { cfg: hindsightCache.live, error: hindsightCache.error, stats: hindsightCache.stats };
      }
      const check = await checkHindsightConnection(cfg);
      hindsightCache = check.ok
        ? { at: now, live: cfg, stats: check.stats as Record<string, unknown> }
        : { at: now, live: null, error: check.error };
      return { cfg: hindsightCache.live, error: hindsightCache.error, stats: hindsightCache.stats };
    }

    const agentWarningType: Record<string, "temperature_above_threshold" | "compressor_abnormal"> = {
      high_temperature: "temperature_above_threshold",
      compressor_failure: "compressor_abnormal",
    };

    function hindsightEventStatus(live: HindsightConfig | null, attempted: boolean): "connected" | "demo_mode" | "unavailable" {
      if (live) return "connected";
      return attempted ? "unavailable" : "demo_mode";
    }

    // memory_events has no FK to maintenance_records, so embedded joins between the two are
    // impossible. Fetch maintenance records separately and stitch by incident_id. The newest
    // maintenance record per incident is attached as `maintenance_records`.
    async function attachMaintenanceRecords(rows: any[]): Promise<any[]> {
      const incidentIds = [...new Set(rows.map((e: any) => e.incident_id).filter(Boolean))];
      const maintByIncident = new Map<string, any>();
      if (incidentIds.length > 0) {
        const { data: maint, error: mErr } = await supabase
          .from("maintenance_records")
          .select("incident_id, action_performed, technician, status, outcome, notes, verification_readings, performed_at")
          .in("incident_id", incidentIds)
          .order("performed_at", { ascending: false });
        if (mErr) throw mErr;
        for (const m of maint ?? []) {
          if (!maintByIncident.has(m.incident_id)) maintByIncident.set(m.incident_id, m);
        }
      }
      return rows.map((e: any) => ({
        ...e,
        maintenance_records: e.incident_id ? maintByIncident.get(e.incident_id) ?? null : null,
      }));
    }

    async function fetchRetainEvents(memoryColumns = "*"): Promise<any[]> {
      const { data: events, error } = await supabase
        .from("memory_events")
        .select(`${memoryColumns}, incidents(code, description, suspected_cause, severity, anomaly_type)`)
        .eq("event_type", "retain");
      if (error) throw error;
      return attachMaintenanceRecords(events ?? []);
    }

    async function buildLocalExperiences(): Promise<HistoricalExperience[]> {
      const retainEvents = await fetchRetainEvents();
      return (retainEvents ?? [])
        .filter((e: any) => e.maintenance_records && e.incidents && agentWarningType[e.incidents.anomaly_type])
        .map((e: any) => ({
          id: e.incidents.code as string,
          incidentSummary: `${e.incidents.code}: ${e.incidents.description}`,
          warningTypes: [agentWarningType[e.incidents.anomaly_type]],
          intervention: {
            action: e.maintenance_records.action_performed as string,
            outcome: (e.maintenance_records.status === "verified_successful"
              ? "resolved"
              : e.maintenance_records.status === "failed"
                ? "failed"
                : "partially_resolved") as "resolved" | "failed" | "partially_resolved",
            notes: (e.maintenance_records.notes ?? undefined) as string | undefined,
          },
          similarity: 1,
          recordedAt: e.maintenance_records.performed_at ?? e.created_at,
        }));
    }

    // Retain a verified maintenance outcome to memory. Only a verified_successful record WITH
    // verification readings qualifies — human approval alone never triggers retention.
    // Dedup: one retention per incident; a previous 'unavailable' attempt may be retried
    // (Hindsight document_id upsert keeps the live copy duplicate-free).
    async function retainVerifiedOutcome(incidentId: string): Promise<
      { ok: true; data: any; message: string } | { ok: false; code: string; message: string; status: number }
    > {
      const { data: incident } = await supabase.from("incidents").select("*, equipment(code)").eq("id", incidentId).maybeSingle();
      if (!incident) return { ok: false, code: "NOT_FOUND", message: "Incident not found", status: 404 };
      const { data: maintRecords } = await supabase.from("maintenance_records").select("*").eq("incident_id", incidentId).order("performed_at", { ascending: false });
      const verified = (maintRecords ?? []).find((m: any) => m.status === "verified_successful");
      if (!verified) {
        return { ok: false, code: "INVALID_STATE", message: "Retention requires a verified successful maintenance outcome; approval alone is not sufficient.", status: 409 };
      }
      if (!verified.verification_readings) {
        return { ok: false, code: "INVALID_STATE", message: "Verification readings are missing; the outcome cannot be treated as verified.", status: 409 };
      }
      const { data: existing } = await supabase
        .from("memory_events")
        .select("id, hindsight_status, hindsight_reference")
        .eq("event_type", "retain")
        .eq("incident_id", incidentId)
        .order("created_at", { ascending: false })
        .limit(1);
      if (existing && existing.length > 0 && existing[0].hindsight_status === "connected") {
        return { ok: true, data: { duplicate: true, memoryEvent: existing[0] }, message: "Experience already retained for this incident; no duplicate created" };
      }
      // Prior attempts with demo_mode/unavailable status never reached Hindsight, so a live
      // retry is required; the document_id upsert keeps the live copy duplicate-free.
      const documentId = `coldtrace-incident-${incident.code}`;
      const mapped = agentWarningType[incident.anomaly_type];
      const experience: HistoricalExperience = {
        id: incident.code,
        incidentSummary: incident.description,
        warningTypes: mapped ? [mapped] : [],
        intervention: {
          action: verified.action_performed,
          outcome: "resolved",
          notes: verified.notes ?? undefined,
        },
        similarity: 1,
        recordedAt: verified.performed_at ?? new Date().toISOString(),
      };
      const { cfg: live } = await liveHindsight();
      let hindsight_status: "connected" | "demo_mode" | "unavailable";
      let source: string;
      let retainError: string | null = null;
      if (live) {
        const retained = await hindsightRetain(live, experience, incident.equipment?.code ?? "", documentId);
        hindsight_status = retained.ok ? "connected" : "unavailable";
        source = retained.ok ? "hindsight" : "local_only";
        if (!retained.ok) retainError = retained.error;
      } else {
        hindsight_status = hindsightEventStatus(null, getHindsightConfig() !== null);
        source = "local_retained_records";
      }
      const { data, error } = await supabase.from("memory_events").insert({
        event_type: "retain",
        incident_id: incidentId,
        equipment_id: incident.equipment_id,
        payload: {
          intervention: verified.action_performed,
          outcome: "verified_successful",
          verification_readings: verified.verification_readings,
          source,
          error: retainError,
        },
        hindsight_status,
        hindsight_reference: documentId,
      }).select().single();
      if (error) throw error;
      await logAudit("system", "memory_retain", "memory_events", data.id, { hindsight: hindsight_status === "connected", source });
      const message = hindsight_status === "connected"
        ? "Experience retained to Hindsight"
        : hindsight_status === "unavailable"
          ? "Hindsight retain failed; experience recorded locally with unavailable status"
          : "Experience retained to local demo memory (Hindsight not connected)";
      return { ok: true, data, message };
    }

    // Recall for one incident: real Hindsight recall when connected, otherwise our own
    // retained records (demo memory). Every attempt is recorded in memory_events.
    async function recallForIncident(incidentId: string): Promise<{ memories: any[]; mode: string; error: string | null }> {
      const { data: incident } = await supabase.from("incidents").select("*, equipment(code)").eq("id", incidentId).maybeSingle();
      if (!incident) return { memories: [], mode: "unavailable", error: "Incident not found" };
      const mapped = agentWarningType[incident.anomaly_type];
      const warningTypes = mapped ? [mapped] : [];
      const { cfg: live } = await liveHindsight();
      let recallFailure: string | null = null;
      if (live && warningTypes.length > 0) {
        const recalled = await hindsightRecall(live, { warningTypes, equipmentCode: incident.equipment?.code ?? undefined }, 5);
        if (recalled.ok) {
          await supabase.from("memory_events").insert({
            event_type: "recall",
            incident_id: incidentId,
            equipment_id: incident.equipment_id,
            payload: { mode: "connected", retrieved: recalled.experiences.length, source: "hindsight" },
            hindsight_status: "connected",
            hindsight_reference: live.bankId,
          });
          return { memories: recalled.experiences, mode: "connected", error: null };
        }
        recallFailure = recalled.error;
      }
      const mode = recallFailure ? "unavailable" : hindsightEventStatus(null, getHindsightConfig() !== null);
      const events = await fetchRetainEvents();
      const relevant = (events ?? []).filter((e: any) => e.equipment_id === incident.equipment_id || e.incidents?.anomaly_type === incident.anomaly_type);
      await supabase.from("memory_events").insert({
        event_type: "recall",
        incident_id: incidentId,
        equipment_id: incident.equipment_id,
        payload: { mode, retrieved: relevant.length, source: "local_retained_records", error: recallFailure },
        hindsight_status: mode,
      });
      return { memories: relevant, mode, error: recallFailure };
    }

    // Local (demo) reflection: compares current trigger readings with retained outcomes.
    async function buildLocalReflection(incident: any): Promise<{ reflection: Record<string, unknown>; relevant: any[] }> {
      const events = await fetchRetainEvents();
      const relevant = (events ?? []).filter((e: any) => e.equipment_id === incident.equipment_id || e.incidents?.anomaly_type === incident.anomaly_type);
      const successful = relevant.filter((e: any) => e.maintenance_records?.status === "verified_successful");
      const failed = relevant.filter((e: any) => e.maintenance_records?.status === "failed");
      const reflection: Record<string, unknown> = {
        current_evidence: incident.trigger_readings,
        historical_successes: successful.map((e: any) => ({ incident: e.incidents?.code, action: e.maintenance_records?.action_performed, outcome: e.maintenance_records?.outcome })),
        historical_failures: failed.map((e: any) => ({ incident: e.incidents?.code, action: e.maintenance_records?.action_performed, outcome: e.maintenance_records?.outcome })),
        differences: "Historical readings and current trigger readings are recorded side by side for human comparison. No fabricated similarity score is generated.",
        missing_evidence: relevant.length === 0 ? ["No retained memory for this equipment or anomaly type", "No prior intervention outcome to compare against"] : [],
        uncertainty: failed.length > 0 ? "A previous intervention failed for this pattern; root cause was not fully addressed by the earlier action." : "Confidence limited by available historical sample size.",
        source: "local_retained_records",
      };
      return { reflection, relevant };
    }

    // ---------- routes ----------
    if (method === "GET" && path === "/equipment") {
      const { data, error } = await supabase.from("equipment").select("*, facilities(code, name)").order("code");
      if (error) throw error;
      return ok(data);
    }

    if (method === "GET" && path.startsWith("/equipment/")) {
      const code = path.split("/")[2];
      const eq = await getEquipmentByCode(code);
      if (!eq) return fail("NOT_FOUND", "Equipment not found", 404);
      const { data: readings } = await supabase.from("readings").select("*").eq("equipment_id", eq.id).order("recorded_at", { ascending: false }).limit(60);
      return ok({ ...eq, readings });
    }

    if (method === "GET" && path === "/readings") {
      const equipmentCode = url.searchParams.get("equipment");
      const limit = Math.min(Number(url.searchParams.get("limit") ?? 100), 500);
      let query = supabase.from("readings").select("*, equipment(code)").order("recorded_at", { ascending: false }).limit(limit);
      if (equipmentCode) {
        const eq = await getEquipmentByCode(equipmentCode);
        if (!eq) return fail("NOT_FOUND", "Equipment not found", 404);
        query = query.eq("equipment_id", eq.id);
      }
      const { data, error } = await query;
      if (error) throw error;
      return ok(data);
    }

    // ---------- simulation ----------
    if (method === "POST" && path === "/simulation/start") {
      const { scenario } = await req.json().catch(() => ({ scenario: "normal" }));
      if (!["normal", "warning", "critical"].includes(scenario)) {
        return fail("VALIDATION_ERROR", "Scenario must be normal, warning or critical");
      }
      const existing = await getSession();
      if (existing && existing.status === "running") {
        return ok(existing, "Simulation already running");
      }
      const { data, error } = await supabase.from("simulation_sessions").insert({ scenario, status: "running" }).select().single();
      if (error) throw error;
      await logAudit("system", "simulation_start", "simulation_session", data.id, { scenario });
      return ok(data, "Simulation started");
    }

    if (method === "POST" && path === "/simulation/pause") {
      const existing = await getSession();
      if (existing) {
        await supabase.from("simulation_sessions").update({ status: "paused" }).eq("id", existing.id);
        await logAudit("system", "simulation_pause", "simulation_session", existing.id);
      }
      return ok(existing ?? null, "Simulation paused");
    }

    if (method === "POST" && path === "/simulation/reset") {
      const existing = await getSession();
      if (existing) {
        await supabase.from("simulation_sessions").update({ status: "stopped" }).eq("id", existing.id);
      }
      // Reset equipment to normal and stop any active anomalies.
      await supabase.from("equipment").update({ status: "normal" }).neq("code", "");
      const { data: openIncidents } = await supabase.from("incidents").select("id, code").neq("status", "resolved");
      if (openIncidents) {
        for (const inc of openIncidents) {
          await supabase.from("incidents").update({ status: "resolved", resolved_at: new Date().toISOString() }).eq("id", inc.id);
          await addEvent(inc.id, "outcome_verification", "Incident resolved during simulation reset.");
        }
      }
      await logAudit("system", "simulation_reset", "simulation_session", existing?.id);
      return ok({ reset: true }, "Simulation reset; equipment back to normal");
    }

    if (method === "GET" && path === "/simulation/status") {
      const session = await getSession();
      return ok(session);
    }

    // The tick endpoint: generates one batch of readings server-side, runs anomaly detection
    // and the whole incident -> memory -> recommendation pipeline. The frontend polls this
    // every N seconds while a session is running; the engine itself lives entirely here.
    if (method === "POST" && path === "/simulation/tick") {
      const session = await getSession();
      if (!session || session.status !== "running") {
        return ok({ ticked: false, reason: "no_active_session" });
      }
      const scenario = session.scenario as "normal" | "warning" | "critical";
      const { data: equipment, error } = await supabase.from("equipment").select("*");
      if (error) throw error;

      const step = (session.step ?? 0) + 1;
      await supabase.from("simulation_sessions").update({ step }).eq("id", session.id);

      const results = [];
      for (const eq of equipment) {
        // Deterministic scenario logic; step controls progression so demos are repeatable.
        let temperature: number, vibration: number, power: number, compressor: string, readingScenario: string;
        if (scenario === "normal") {
          temperature = 4 + Math.sin(step / 3) * 0.8;
          vibration = 0.9;
          power = 7 + Math.sin(step / 2) * 0.3;
          compressor = "running";
          readingScenario = "normal";
        } else if (scenario === "warning") {
          // gradual rise over steps
          temperature = 5 + step * 0.7;
          vibration = 1.6 + step * 0.15;
          power = 7.5 + step * 0.1;
          compressor = step % 4 === 0 ? "unstable" : "running";
          readingScenario = "warning";
        } else {
          temperature = 6 + step * 1.8;
          vibration = 2.4 + step * 0.2;
          power = 8 + step * 0.4;
          compressor = step > 3 ? "stopped" : "unstable";
          readingScenario = "critical";
        }
        temperature = Math.round(temperature * 10) / 10;
        vibration = Math.round(vibration * 100) / 100;
        power = Math.round(power * 100) / 100;

        const { data: reading, error: rErr } = await supabase.from("readings").insert({
          equipment_id: eq.id,
          temperature,
          vibration,
          power_kw: power,
          compressor_state: compressor,
          scenario: readingScenario,
        }).select().single();
        if (rErr) throw rErr;

        results.push({ equipment: eq.code, reading });
      }

      // ---- Equipment status + vibration watch (the agent does not analyse vibration yet) ----
      const pipeline: Array<Record<string, unknown>> = [];
      const vibrationAlerts = new Map<string, { severity: string; description: string }>();
      for (const eq of equipment) {
        const reading = results.find((r) => r.equipment === eq.code)!.reading;
        let status: string = reading.scenario === "normal" ? "normal" : "warning";
        if (reading.temperature >= eq.critical_threshold || reading.compressor_state === "stopped") status = "critical";
        if (reading.vibration >= 2.0) {
          status = reading.vibration >= 3.0 ? "critical" : "warning";
          vibrationAlerts.set(eq.id, {
            severity: reading.vibration >= 3.0 ? "critical" : "warning",
            description: `Abnormal vibration detected at ${reading.vibration} mm/s.`,
          });
        }
        await supabase.from("equipment").update({ status }).eq("id", eq.id);
      }

      // ---- AI agent analysis: analyzeColdtrace runs exactly once per tick batch ----
      const { data: recentRows, error: recentErr } = await supabase
        .from("readings")
        .select("equipment_id, temperature, compressor_state, recorded_at, vibration, power_kw")
        .order("recorded_at", { ascending: false })
        .limit(equipment.length * 12);
      if (recentErr) throw recentErr;
      const readingRows = (recentRows ?? []).slice().reverse().map((r: any) => ({
        equipment_id: r.equipment_id,
        temperature: Number(r.temperature),
        compressor_state: r.compressor_state,
        recorded_at: r.recorded_at,
        vibration: r.vibration === null || r.vibration === undefined ? undefined : Number(r.vibration),
        power_kw: r.power_kw === null || r.power_kw === undefined ? undefined : Number(r.power_kw),
      }));

      // Memory recall before analysis: prefer real Hindsight recall; fall back to our own
      // retained records (demo memory). Recall failure never blocks detection.
      const { cfg: live, error: hindsightError } = await liveHindsight();
      const configured = getHindsightConfig() !== null;
      let experiences: HistoricalExperience[] = [];
      let recallMode: "connected" | "demo_mode" | "unavailable" = hindsightEventStatus(live, configured);
      let recallRetrieved = 0;
      if (live) {
        let liveFailed = false;
        for (const wt of new Set(Object.values(agentWarningType))) {
          const recalled = await hindsightRecall(live, { warningTypes: [wt] }, 5);
          if (recalled.ok) {
            for (const exp of recalled.experiences) {
              if (!experiences.some((e) => e.id === exp.id)) experiences.push(exp);
            }
          } else {
            liveFailed = true;
          }
        }
        recallRetrieved = experiences.length;
        if (liveFailed && experiences.length === 0) {
          recallMode = "unavailable";
          experiences = await buildLocalExperiences();
          recallRetrieved = experiences.length;
        }
      } else {
        experiences = await buildLocalExperiences();
        recallRetrieved = experiences.length;
      }

      const analysis = await analyzeColdtrace({
        readingRows,
        equipment: equipment.map((eq: any) => ({
          id: eq.id,
          code: eq.code,
          warning_threshold: Number(eq.warning_threshold),
          critical_threshold: Number(eq.critical_threshold),
        })),
        experiences,
      });

      // Surface inputs the agent does not support (vibration, power, unmapped warning types).
      for (const note of analysis.unsupportedInputs) {
        await logAudit("system", "agent_unsupported_input", "readings", undefined, { note });
      }

      // ---- Persist agent incidents (deduplicated per equipment + anomaly type) ----
      const insertForIndex = new Map<number, (typeof analysis.incidentInserts)[number]>();
      let mappedPointer = 0;
      analysis.analysis.incidents.forEach((entry, idx) => {
        const hasMappedWarning = entry.incident.warnings.some((w) => mapAnomalyType(w.type) !== null);
        if (hasMappedWarning) insertForIndex.set(idx, analysis.incidentInserts[mappedPointer++]);
      });

      const incidentIdByIndex: (string | null)[] = analysis.analysis.incidents.map(() => null);
      for (let idx = 0; idx < analysis.analysis.incidents.length; idx++) {
        const entry = analysis.analysis.incidents[idx];
        const insert = insertForIndex.get(idx);
        const eq = equipment.find((e: any) => e.id === entry.incident.equipmentId);
        if (!insert || !eq) continue;

        // Deduplication: skip if an open (non-resolved) incident already exists for this equipment + anomaly type.
        const { data: dupes } = await supabase
          .from("incidents")
          .select("id, code")
          .eq("equipment_id", eq.id)
          .eq("anomaly_type", insert.anomaly_type)
          .neq("status", "resolved")
          .limit(1);
        if (dupes && dupes.length > 0) {
          incidentIdByIndex[idx] = dupes[0].id;
          pipeline.push({ equipment: eq.code, anomaly: insert.anomaly_type, incident: dupes[0].code, action: "deduplicated" });
          continue;
        }

        const code = `INC-${Date.now().toString(36).toUpperCase().slice(-6)}-${eq.code.split("-")[1]}`;
        const { data: incident, error: iErr } = await supabase.from("incidents").insert({
          code,
          equipment_id: eq.id,
          facility_id: eq.facility_id,
          anomaly_type: insert.anomaly_type,
          severity: insert.severity,
          description: insert.description,
          suspected_cause: "Pending investigation with AI memory recall",
          trigger_readings: insert.trigger_readings,
          status: "open",
        }).select().single();
        if (iErr) throw iErr;
        incidentIdByIndex[idx] = incident.id;

        await addEvent(incident.id, "anomaly_detected", entry.incident.warnings.map((w) => w.description).join(" "));
        await addEvent(incident.id, "incident_created", `Incident ${code} created by AI agent analysis.`);
        await logAudit("system", "incident_created", "incidents", incident.id, { anomaly: insert.anomaly_type, severity: insert.severity, source: "agent" });
        pipeline.push({ equipment: eq.code, anomaly: insert.anomaly_type, incident: code, action: "created_by_agent" });
      }

      // ---- Vibration incidents: explicitly outside agent scope, flagged for human review ----
      for (const [equipmentId, alert] of vibrationAlerts) {
        const eq = equipment.find((e: any) => e.id === equipmentId)!;
        const { data: dupes } = await supabase
          .from("incidents")
          .select("id, code")
          .eq("equipment_id", equipmentId)
          .eq("anomaly_type", "abnormal_vibration")
          .neq("status", "resolved")
          .limit(1);
        if (dupes && dupes.length > 0) continue;
        const code = `INC-${Date.now().toString(36).toUpperCase().slice(-6)}-${eq.code.split("-")[1]}`;
        const { data: incident, error: iErr } = await supabase.from("incidents").insert({
          code,
          equipment_id: equipmentId,
          facility_id: eq.facility_id,
          anomaly_type: "abnormal_vibration",
          severity: alert.severity,
          description: alert.description,
          suspected_cause: "Pending investigation with AI memory recall",
          trigger_readings: results.find((r) => r.equipment === eq.code)!.reading,
          status: "open",
        }).select().single();
        if (iErr) throw iErr;
        await addEvent(incident.id, "anomaly_detected", alert.description);
        await addEvent(incident.id, "incident_created", `Incident ${code} created from vibration monitoring (outside AI agent scope, flagged for human review).`);
        pipeline.push({ equipment: eq.code, anomaly: "abnormal_vibration", incident: code, action: "created" });
      }

      // ---- Persist agent recommendations (pending_review; approval never re-runs the agent) ----
      const recCounter = new Map<number, number>();
      for (const rec of analysis.recommendationInserts) {
        const incidentId = incidentIdByIndex[rec.incident_index];
        if (!incidentId) continue;
        const entry = analysis.analysis.incidents[rec.incident_index];
        const eq = equipment.find((e: any) => e.id === entry.incident.equipmentId);

        const { data: existingRecs } = await supabase.from("recommendations").select("id").eq("incident_id", incidentId).limit(1);
        if (existingRecs && existingRecs.length > 0) {
          pipeline.push({ incident: incidentId, action: "recommendation_deduplicated" });
          continue;
        }

        const n = recCounter.get(rec.incident_index) ?? 0;
        recCounter.set(rec.incident_index, n + 1);
        const agentRec = entry.recommendations[n];
        const risk = agentRec
          ? `Agent confidence ${(agentRec.confidence * 100).toFixed(0)}%, basis: ${agentRec.basis}. ${agentRec.uncertaintyNotes.join(" ")}`.trim()
          : "Generated by AI agent analysis; human approval required.";

        const recCode = `REC-${Date.now().toString(36).toUpperCase().slice(-6)}-${eq ? eq.code.split("-")[1] : "X"}`;
        const { data: savedRec, error: recErr } = await supabase.from("recommendations").insert({
          code: recCode,
          incident_id: incidentId,
          equipment_id: entry.incident.equipmentId,
          recommended_action: rec.recommended_action,
          reasoning: rec.reasoning,
          current_evidence: rec.current_evidence,
          historical_experience: rec.historical_experience,
          risk_assessment: risk,
          status: "pending_review",
        }).select().single();
        if (recErr) throw recErr;

        await addEvent(incidentId, "recommendation_prepared", `Recommendation ${recCode} prepared by AI agent (basis: ${agentRec?.basis ?? "general_investigative"}). Awaiting human approval.`);
        await logAudit("system", "recommendation_created", "recommendations", savedRec.id, { source: "agent" });
        pipeline.push({ recommendation: recCode, incident: incidentId, action: "created_by_agent" });
      }

      // One recall record per analysis batch: documents which memory source fed the agent.
      if (analysis.analysis.incidents.length > 0) {
        await supabase.from("memory_events").insert({
          event_type: "recall",
          payload: {
            mode: recallMode,
            retrieved: recallRetrieved,
            source: recallMode === "connected" ? "hindsight" : "local_retained_records",
            error: recallMode === "unavailable" ? (hindsightError ?? "Hindsight recall failed") : null,
          },
          hindsight_status: recallMode,
          hindsight_reference: recallMode === "connected" && live ? live.bankId : null,
        });
      }

      return ok(
        { ticked: true, step, readings: results, pipeline, unsupportedInputs: analysis.unsupportedInputs, memory: { mode: recallMode, retrieved: recallRetrieved } },
        `Tick ${step}: ${results.length} readings processed, ${analysis.incidentInserts.length} agent incident(s), ${analysis.recommendationInserts.length} agent recommendation(s)`,
      );
    }

    // ---------- incidents ----------
    if (method === "GET" && path === "/incidents") {
      const { status, severity, equipment, search } = Object.fromEntries(url.searchParams);
      let query = supabase.from("incidents").select("*, equipment(code, name), facilities(code, name)").order("detected_at", { ascending: false });
      if (status) query = query.eq("status", status);
      if (severity) query = query.eq("severity", severity);
      if (equipment) query = query.eq("equipment.code", equipment);
      if (search) query = query.or(`code.ilike.%${search}%,description.ilike.%${search}%`);
      const { data, error } = await query;
      if (error) throw error;
      return ok(data);
    }

    if (method === "GET" && path.startsWith("/incidents/")) {
      const id = path.split("/")[2];
      const { data: incident } = await supabase.from("incidents").select("*, equipment(*), facilities(code, name)").eq("id", id).maybeSingle();
      if (!incident) return fail("NOT_FOUND", "Incident not found", 404);
      const { data: events } = await supabase.from("incident_events").select("*").eq("incident_id", id).order("created_at");
      const { data: recs } = await supabase.from("recommendations").select("*").eq("incident_id", id).order("created_at", { ascending: false });
      const { data: maint } = await supabase.from("maintenance_records").select("*").eq("incident_id", id).order("performed_at", { ascending: false });
      return ok({ ...incident, events, recommendations: recs, maintenance: maint });
    }

    if (method === "PATCH" && path.startsWith("/incidents/")) {
      const id = path.split("/")[2];
      const body = await req.json();
      const { status } = body;
      if (!["open", "in_review", "maintenance", "resolved"].includes(status)) {
        return fail("VALIDATION_ERROR", "Invalid incident status");
      }
      const { data, error } = await supabase.from("incidents").update({ status, resolved_at: status === "resolved" ? new Date().toISOString() : null }).eq("id", id).select().single();
      if (error) throw error;
      await logAudit("system", "incident_status_change", "incidents", id, { status });
      return ok(data, "Incident updated");
    }

    // ---------- memory ----------
    if (method === "GET" && path === "/memory/status") {
      const cfg = getHindsightConfig();
      if (!cfg) {
        const diag = getHindsightDiagnostics();
        const allPresent = Object.values(diag).every((d: any) => d.present);
        const malformed = !allPresent
          ? "one or more variables are missing"
          : "HINDSIGHT_BASE_URL is present but is not a valid http(s) URL";
        return ok({
          configured: allPresent,
          status: "configuration_required",
          mode: "DEMO_MODE",
          diagnostics: diag,
          message: allPresent
            ? `Hindsight variables exist but could not be used: ${malformed}; memory runs on local retained records in demo mode.`
            : "HINDSIGHT_BASE_URL and HINDSIGHT_BANK_ID are required (HINDSIGHT_API_KEY is optional for self-hosted OSS); memory runs on local retained records in demo mode.",
        });
      }
      const { cfg: live, error, stats } = await liveHindsight();
      if (live) {
        return ok({
          configured: true,
          status: "connected",
          mode: "LIVE",
          bankId: live.bankId,
          stats: stats ?? null,
          lastCheckedAt: new Date().toISOString(),
        });
      }
      return ok({
        configured: true,
        status: "unavailable",
        mode: "DISCONNECTED",
        bankId: cfg.bankId,
        error: error ?? "Hindsight service could not be reached",
        lastCheckedAt: new Date().toISOString(),
      });
    }

    if (method === "GET" && path === "/memory/history") {
      const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 200);
      const { data, error } = await supabase
        .from("memory_events")
        .select("*, incidents(code, description, anomaly_type)")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return ok(await attachMaintenanceRecords(data ?? []));
    }

    if (method === "POST" && path === "/memory/retain") {
      const body = await req.json();
      const { incident_id } = body;
      if (!incident_id) return fail("VALIDATION_ERROR", "incident_id is required");
      const result = await retainVerifiedOutcome(incident_id);
      if (!result.ok) return fail(result.code, result.message, result.status);
      return ok(result.data, result.message);
    }

    if (method === "POST" && path === "/memory/recall") {
      const body = await req.json();
      const { incident_id } = body;
      if (!incident_id) return fail("VALIDATION_ERROR", "incident_id is required");
      const result = await recallForIncident(incident_id);
      if (result.error === "Incident not found") return fail("NOT_FOUND", "Incident not found", 404);
      return ok(
        { memories: result.memories, mode: result.mode, error: result.error },
        `Retrieved ${result.memories.length} relevant memory record(s) (mode: ${result.mode})`,
      );
    }

    // Legacy alias kept for the existing frontend contract; same logic as /memory/recall.
    if (method === "POST" && path === "/memory/search") {
      const body = await req.json();
      const { incident_id } = body;
      if (!incident_id) return fail("VALIDATION_ERROR", "incident_id is required");
      const result = await recallForIncident(incident_id);
      if (result.error === "Incident not found") return fail("NOT_FOUND", "Incident not found", 404);
      return ok(
        { memories: result.memories, mode: result.mode, error: result.error },
        `Retrieved ${result.memories.length} relevant memory record(s) (mode: ${result.mode})`,
      );
    }

    if (method === "POST" && path === "/memory/reflect") {
      const body = await req.json();
      const { incident_id } = body;
      if (!incident_id) return fail("VALIDATION_ERROR", "incident_id is required");
      const { data: incident } = await supabase.from("incidents").select("*, equipment(code, name)").eq("id", incident_id).maybeSingle();
      if (!incident) return fail("NOT_FOUND", "Incident not found", 404);
      const local = await buildLocalReflection(incident);
      const { cfg: live } = await liveHindsight();
      let reflection = local.reflection;
      let status: "connected" | "demo_mode" | "unavailable" = hindsightEventStatus(null, getHindsightConfig() !== null);
      if (live) {
        const refl = await hindsightReflect(
          live,
          `Incident ${incident.code} on equipment ${incident.equipment?.code ?? "unknown"}: ${incident.description}. Anomaly type: ${incident.anomaly_type}.`,
        );
        if (refl.ok) {
          reflection = {
            summary: refl.text,
            evidence: refl.evidence,
            historical_successes: local.reflection.historical_successes,
            historical_failures: local.reflection.historical_failures,
            current_evidence: incident.trigger_readings,
            source: "hindsight",
          };
          status = "connected";
        } else {
          reflection = { ...local.reflection, error: refl.error };
          status = "unavailable";
        }
      }
      await supabase.from("memory_events").insert({
        event_type: "reflect",
        incident_id,
        equipment_id: incident.equipment_id,
        payload: reflection,
        hindsight_status: status,
        hindsight_reference: status === "connected" && live ? live.bankId : null,
      });
      return ok({ incident, reflection, memories: local.relevant }, "Reflection completed");
    }

    // ---------- recommendations ----------
    if (method === "GET" && path === "/recommendations") {
      const { data, error } = await supabase.from("recommendations").select("*, incidents(code, status, severity), equipment(code, name)").order("created_at", { ascending: false });
      if (error) throw error;
      return ok(data);
    }

    if (method === "GET" && path.startsWith("/recommendations/")) {
      const id = path.split("/")[2];
      const { data: rec } = await supabase.from("recommendations").select("*, incidents(*), equipment(*)").eq("id", id).maybeSingle();
      if (!rec) return fail("NOT_FOUND", "Recommendation not found", 404);
      const { data: reviews } = await supabase.from("recommendation_reviews").select("*").eq("recommendation_id", id).order("created_at");
      return ok({ ...rec, reviews });
    }

    if (method === "POST" && path === "/recommendations/generate") {
      const body = await req.json();
      const { incident_id } = body;
      if (!incident_id) return fail("VALIDATION_ERROR", "incident_id is required");
      const { data: incident } = await supabase.from("incidents").select("*").eq("id", incident_id).maybeSingle();
      if (!incident) return fail("NOT_FOUND", "Incident not found", 404);
      const { data: existing } = await supabase.from("recommendations").select("id").eq("incident_id", incident_id);
      if (existing && existing.length > 0) {
        return ok(existing, "Recommendation already exists for this incident");
      }
      const pastEvents = (await fetchRetainEvents("id, equipment_id")).filter((e: any) => e.equipment_id === incident.equipment_id);
      const successful = (pastEvents ?? []).filter((e: any) => e.maintenance_records?.status === "verified_successful");
      const failed = (pastEvents ?? []).filter((e: any) => e.maintenance_records?.status === "failed");
      const action = successful.length > 0
        ? `Perform ${successful[0].maintenance_records.action_performed.toLowerCase()} (as in ${successful[0].incidents.code})`
        : "Escalate for full diagnostic inspection before repeating any prior intervention";
      const code = `REC-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      const { data: rec, error: recErr } = await supabase.from("recommendations").insert({
        code,
        incident_id,
        equipment_id: incident.equipment_id,
        recommended_action: action,
        reasoning: successful.length > 0
          ? `Based on ${successful[0].incidents.code}: similar pattern, verified successful outcome with ${successful[0].maintenance_records.action_performed.toLowerCase()}.`
          : "Historical evidence shows prior interventions did not resolve similar symptoms; recommend deeper inspection.",
        current_evidence: incident.trigger_readings,
        historical_experience: { successful: successful.length, failed: failed.length, retrieved: (pastEvents ?? []).length },
        risk_assessment: successful.length > 0 ? "Low: previously verified successful for similar pattern." : "Elevated: prior intervention failed for this pattern.",
        status: "pending_review",
      }).select().single();
      if (recErr) throw recErr;
      await addEvent(incident_id, "recommendation_prepared", `Recommendation ${code} generated on demand.`);
      return ok(rec, "Recommendation generated");
    }

    if (method === "POST" && path.startsWith("/recommendations/") && path.endsWith("/approve")) {
      const id = path.split("/")[2];
      const body = await req.json();
      const { note, reviewer } = body;
      const { data: rec } = await supabase.from("recommendations").select("*, incident_id").eq("id", id).maybeSingle();
      if (!rec) return fail("NOT_FOUND", "Recommendation not found", 404);
      if (rec.status !== "pending_review") return fail("INVALID_STATE", "Only pending recommendations can be approved");
      await supabase.from("recommendations").update({ status: "approved" }).eq("id", id);
      await supabase.from("recommendation_reviews").insert({ recommendation_id: id, reviewer: reviewer ?? "Operator", action: "approved", note });
      await addEvent(rec.incident_id, "human_review", `Recommendation approved by ${reviewer ?? "Operator"}. ${note ?? ""}`);
      await supabase.from("incidents").update({ status: "in_review" }).eq("id", rec.incident_id);
      await logAudit(reviewer ?? "Operator", "recommendation_approve", "recommendations", id);
      return ok({ id, status: "approved" }, "Recommendation approved");
    }

    if (method === "POST" && path.startsWith("/recommendations/") && path.endsWith("/reject")) {
      const id = path.split("/")[2];
      const body = await req.json();
      const { note, reviewer } = body;
      const { data: rec } = await supabase.from("recommendations").select("*, incident_id").eq("id", id).maybeSingle();
      if (!rec) return fail("NOT_FOUND", "Recommendation not found", 404);
      if (rec.status !== "pending_review") return fail("INVALID_STATE", "Only pending recommendations can be rejected");
      await supabase.from("recommendations").update({ status: "rejected" }).eq("id", id);
      await supabase.from("recommendation_reviews").insert({ recommendation_id: id, reviewer: reviewer ?? "Operator", action: "rejected", note });
      await addEvent(rec.incident_id, "human_review", `Recommendation rejected by ${reviewer ?? "Operator"}. ${note ?? "No note provided."}`);
      await logAudit(reviewer ?? "Operator", "recommendation_reject", "recommendations", id);
      return ok({ id, status: "rejected" }, "Recommendation rejected");
    }

    // ---------- maintenance ----------
    if (method === "GET" && path === "/maintenance") {
      const { data, error } = await supabase.from("maintenance_records").select("*, incidents(code), equipment(code, name)").order("performed_at", { ascending: false });
      if (error) throw error;
      return ok(data);
    }

    if (method === "POST" && path === "/maintenance") {
      const body = await req.json();
      const { equipment_id, incident_id, action_performed, technician, notes } = body;
      if (!equipment_id || !action_performed || !technician) {
        return fail("VALIDATION_ERROR", "equipment_id, action_performed and technician are required");
      }
      const code = `MAINT-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      const { data, error } = await supabase.from("maintenance_records").insert({
        code, equipment_id, incident_id: incident_id || null, action_performed, technician, notes,
        status: "proposed",
      }).select().single();
      if (error) throw error;
      if (incident_id) await addEvent(incident_id, "maintenance_action", `Maintenance ${code} proposed: ${action_performed}. Technician: ${technician}.`, technician);
      await logAudit(technician, "maintenance_create", "maintenance_records", data.id);
      return ok(data, "Maintenance record created");
    }

    if (method === "PATCH" && path.startsWith("/maintenance/")) {
      const id = path.split("/")[2];
      const body = await req.json();
      const { status, outcome, verification_readings, follow_up_notes, technician } = body;
      const valid = ["proposed", "approved", "in_progress", "completed", "verified_successful", "failed", "unable_to_determine"];
      if (status && !valid.includes(status)) return fail("VALIDATION_ERROR", "Invalid maintenance status");

      const { data: record } = await supabase.from("maintenance_records").select("*, incident_id, equipment_id").eq("id", id).maybeSingle();
      if (!record) return fail("NOT_FOUND", "Maintenance record not found", 404);

      const updates: Record<string, unknown> = {};
      if (status) updates.status = status;
      if (outcome) updates.outcome = outcome;
      if (verification_readings) updates.verification_readings = verification_readings;
      if (follow_up_notes) updates.follow_up_notes = follow_up_notes;

      // Outcome verification is a separate, explicit step: verification readings are required
      // to mark a record verified_successful.
      if (status === "verified_successful" && !verification_readings) {
        return fail("VALIDATION_ERROR", "Verification readings are required to mark outcome as verified successful");
      }

      const { data, error } = await supabase.from("maintenance_records").update(updates).eq("id", id).select().single();
      if (error) throw error;

      if (record.incident_id) {
        if (status === "completed") {
          await addEvent(record.incident_id, "maintenance_action", `Maintenance performed by ${technician ?? "technician"}. Awaiting verification readings.`, technician);
          await supabase.from("incidents").update({ status: "maintenance" }).eq("id", record.incident_id);
        }
        if (["verified_successful", "failed", "unable_to_determine"].includes(status)) {
          await addEvent(record.incident_id, "outcome_verification", `Outcome recorded: ${status.replace(/_/g, " ")}. ${outcome ?? ""}`, technician);
          if (status === "verified_successful") {
            await supabase.from("incidents").update({ status: "resolved", resolved_at: new Date().toISOString() }).eq("id", record.incident_id);
            await supabase.from("equipment").update({ status: "normal" }).eq("id", record.equipment_id);
            // Memory retention only after verified outcome; a Hindsight failure must not break the outcome update.
            try {
              await retainVerifiedOutcome(record.incident_id);
            } catch (retainErr) {
              await logAudit("system", "memory_retain_error", "memory_events", undefined, {
                error: retainErr instanceof Error ? retainErr.message : "unknown retention error",
              });
            }
          }
        }
      }
      await logAudit(technician ?? "system", "maintenance_update", "maintenance_records", id, { status });
      return ok(data, "Maintenance record updated");
    }

    // ---------- overview / dashboard ----------
    if (method === "GET" && path === "/overview") {
      const { data: equipment } = await supabase.from("equipment").select("*, facilities(code, name)");
      const { data: incidents } = await supabase.from("incidents").select("*, equipment(code)").order("detected_at", { ascending: false });
      const { count: memoryCount } = await supabase.from("memory_events").select("id", { count: "exact", head: true });
      const { data: latestReadings } = await supabase.from("readings").select("*, equipment(code)").order("recorded_at", { ascending: false }).limit(50);
      const active = (incidents ?? []).filter((i) => i.status !== "resolved");
      return ok({
        equipment: equipment ?? [],
        incidents: incidents ?? [],
        memoryCount: memoryCount ?? 0,
        latestReadings: latestReadings ?? [],
        stats: {
          totalEquipment: (equipment ?? []).length,
          normal: (equipment ?? []).filter((e) => e.status === "normal").length,
          warning: (equipment ?? []).filter((e) => e.status === "warning").length,
          critical: (equipment ?? []).filter((e) => e.status === "critical").length,
          activeIncidents: active.length,
          totalIncidents: (incidents ?? []).length,
          criticalIncidents: (incidents ?? []).filter((i) => i.severity === "critical" && i.status !== "resolved").length,
        },
      });
    }

    return fail("NOT_FOUND", `No route for ${method} ${path}`, 404);
  } catch (err) {
    return json({ success: false, error: { code: "INTERNAL_ERROR", message: err instanceof Error ? err.message : "Unexpected server error" } }, 500);
  }
});