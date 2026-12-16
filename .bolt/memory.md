# Project memory

## Product intent & audience

- COLDTRACE: industrial cold-chain equipment monitoring SaaS (existing project, continuation work).
- Seven modules: Overview Dashboard, Live Equipment Monitoring, Incident Management, AI Memory & Insights, AI Recommendations, Maintenance History, Settings.
- Backend-controlled equipment simulation → anomaly detection → incident creation (with dedup) → memory recall → AI recommendations → human approval → maintenance workflow → outcome verification → experience retention to memory.
- Audience: team project with role split — frontend owner (pages, nav, themes, charts, forms, integration) and backend owner (Bolt Database schema, server functions, auth, business logic). Other members handle Hindsight integration, simulation/anomaly detection, QA, docs/demo.

## Brand personality & voice

- Professional industrial SaaS tone; honest and non-exaggerated (label simulated readings and demo memories; never claim unverified integrations).

## Visual design & UX direction

- Light and dark themes via a theme system; responsive across breakpoints.
- Sidebar + topbar app shell, login screen, routed pages via React Router.
- Dashboard: KPI cards, equipment health donut, temperature trend chart with warning/critical threshold lines, facility risk panel, AI insight, recent incidents table.
- Monitoring: simulation control panel (start/pause/reset, scenario + interval selectors), equipment cards with live readings, detail panel with Overview/Telemetry/Incidents/Maintenance tabs.
- Incidents: summary counts, searchable/filterable/paginated table, side-panel detail with timeline, triggering readings, status updates.
- Memory page: DEMO MODE badge, recall/reflection console, memory category sections (historical incidents, warning patterns, interventions, successful/failed outcomes).
- Recommendations: status counts, cards with three-section detail (current evidence / historical experience / recommended action), approve/reject with review notes and audit trail.
- Maintenance: record creation form, outcome states (proposed → in progress → completed → verified successful/failed/unable to determine), verification dialog requiring fresh readings.
- Settings: profile, per-equipment threshold editing with validation, simulation info, Hindsight integration status, notification prefs, theme, app info.

## Decisions, constraints & rationale

- Stack: React + TypeScript + Vite (JSX, Tailwind, lucide-react only; `@/` path alias). No Supabase — Bolt Database with 12 tables, RLS, indexes, seeded demo records.
- Backend logic lives in a server-side API edge function: simulation ticks, anomaly detection, duplicate-incident prevention, incident pipeline (memory recall → recommendation generation), approval/rejection, outcome verification.
- Experience is only retained to memory after a *verified successful* outcome.
- Hindsight adapter runs in clearly labelled DEMO MODE (retrieval from app's own retained records); switches to CONNECTED only after verified check with server-side credentials. Never expose keys or invent Hindsight API methods.
- No hardcoded live KPIs, no decorative buttons, no resetting database, no regeneration of working files.
- Work pattern: one focused task at a time due to limited Bolt credits; verify before moving on; report modified files and remaining issues.
- Demo flow: Monitoring (warning scenario) → auto incident + recommendation → approve → record maintenance → verify with fresh readings → memory retention; reset to replay. Two seeded demonstration cases (successful condenser cleaning; failed relay replacement from misdiagnosed refrigerant leak).

## Open questions & assumptions

- Hindsight credentials are not provisioned; adapter readiness pending real integration test.
- Authentication currently minimal (login screen); Stage 6 security/audit-log hardening may need further work.
- Production build verified this session; ongoing QA/responsive polish per Stage 7 still open as a continuous concern.