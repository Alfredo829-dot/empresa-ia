// State store & persistence for Empresa IA (strictly separated from API keys)
import { COMPANY_TEMPLATES, uid } from "./templates.js";

const STATE_KEY = "empresa_ia_state_v1";

export const TICKET_STATUSES = [
  { id: "backlog", label: "Backlog", badge: "badge-neutral" },
  { id: "todo", label: "Por hacer", badge: "badge-accent" },
  { id: "in_progress", label: "En proceso", badge: "badge-amber" },
  { id: "in_review", label: "En revisión", badge: "badge-accent" },
  { id: "done", label: "Listo", badge: "badge-ok" },
  { id: "blocked", label: "Bloqueado", badge: "badge-red" }
];

export const PRIORITIES = [
  { id: "high", label: "Alta", badge: "badge-red" },
  { id: "medium", label: "Media", badge: "badge-amber" },
  { id: "low", label: "Baja", badge: "badge-neutral" }
];

let state = loadState();
const listeners = new Set();

function createInitialState() {
  const firstCompany = COMPANY_TEMPLATES[0].build();
  return {
    version: 1,
    activeCompanyId: firstCompany.id,
    companies: [firstCompany]
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.companies) || parsed.companies.length === 0) {
      return createInitialState();
    }
    if (!parsed.companies.some((c) => c.id === parsed.activeCompanyId)) {
      parsed.activeCompanyId = parsed.companies[0].id;
    }
    return parsed;
  } catch {
    return createInitialState();
  }
}

export function saveState() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error("Failed saving state:", e);
  }
  listeners.forEach((fn) => {
    try { fn(state); } catch (e) { console.error(e); }
  });
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getState() {
  return state;
}

export function getActiveCompany() {
  return state.companies.find((c) => c.id === state.activeCompanyId) || state.companies[0];
}

export function getCompanyById(companyId) {
  return state.companies.find((c) => c.id === companyId) || null;
}

export function setActiveCompany(companyId) {
  if (state.companies.some((c) => c.id === companyId)) {
    state.activeCompanyId = companyId;
    saveState();
  }
}

export function createCompany(templateId, customName) {
  const tpl = COMPANY_TEMPLATES.find((t) => t.id === templateId) || COMPANY_TEMPLATES[0];
  const company = tpl.build(customName?.trim() || "");
  state.companies.push(company);
  state.activeCompanyId = company.id;
  saveState();
  return company;
}

export function updateCompany(companyId, patch) {
  const co = getCompanyById(companyId);
  if (!co) return null;
  Object.assign(co, patch);
  addAudit(co, "company", "Tú (Dueño)", "Actualizó configuración de la empresa.");
  saveState();
  return co;
}

export function deleteCompany(companyId) {
  if (state.companies.length <= 1) return false;
  state.companies = state.companies.filter((c) => c.id !== companyId);
  if (state.activeCompanyId === companyId) {
    state.activeCompanyId = state.companies[0].id;
  }
  saveState();
  return true;
}

// Audit Log
export function addAudit(company, type, actor, message, meta = null) {
  if (!company) return;
  company.audit = company.audit || [];
  company.audit.unshift({
    id: uid("aud"),
    type,
    actor,
    message,
    meta,
    createdAt: new Date().toISOString()
  });
  if (company.audit.length > 300) company.audit.length = 300;
}

// Agents CRUD
export function addAgent(companyId, agentData) {
  const co = getCompanyById(companyId);
  if (!co) return null;
  const agent = {
    id: uid("ag"),
    name: agentData.name?.trim() || "Nuevo Agente",
    role: agentData.role?.trim() || "Especialista",
    avatar: agentData.avatar?.trim() || "🤖",
    managerId: agentData.managerId || "owner",
    provider: agentData.provider || "auto",
    model: agentData.model?.trim() || "qwen/qwen3.8-27b",
    monthlyBudgetUsd: Math.max(0.1, Number(agentData.monthlyBudgetUsd) || 1.0),
    status: agentData.status || "active",
    instructions: agentData.instructions?.trim() || "Ejecuta tus tickets asignados con entregables claros y accionables."
  };
  co.agents.push(agent);
  addAudit(co, "org", "Tú (Dueño)", `Contrató a ${agent.name} (${agent.role}).`);
  saveState();
  return agent;
}

export function updateAgent(companyId, agentId, patch) {
  const co = getCompanyById(companyId);
  if (!co) return null;
  const ag = co.agents.find((a) => a.id === agentId);
  if (!ag) return null;
  Object.assign(ag, patch);
  addAudit(co, "org", "Tú (Dueño)", `Actualizó a ${ag.name} (${ag.role}).`);
  saveState();
  return ag;
}

export function toggleAgentPause(companyId, agentId) {
  const co = getCompanyById(companyId);
  if (!co) return null;
  const ag = co.agents.find((a) => a.id === agentId);
  if (!ag) return null;
  ag.status = ag.status === "paused" ? "active" : "paused";
  addAudit(co, "org", "Tú (Dueño)", `${ag.status === "paused" ? "Pausó" : "Reanudó"} a ${ag.name}.`);
  saveState();
  return ag;
}

export function fireAgent(companyId, agentId) {
  const co = getCompanyById(companyId);
  if (!co) return false;
  const ag = co.agents.find((a) => a.id === agentId);
  if (!ag) return false;
  const fallbackManager = ag.managerId || "owner";
  co.agents.forEach((other) => {
    if (other.managerId === agentId) other.managerId = fallbackManager;
  });
  co.tickets.forEach((t) => {
    if (t.assigneeId === agentId) t.assigneeId = null;
    if (t.checkedOutBy === agentId) t.checkedOutBy = null;
  });
  co.agents = co.agents.filter((a) => a.id !== agentId);
  addAudit(co, "org", "Tú (Dueño)", `Despidió a ${ag.name} (${ag.role}).`);
  saveState();
  return true;
}

// Projects
export function addProject(companyId, name, description = "") {
  const co = getCompanyById(companyId);
  if (!co) return null;
  const prj = { id: uid("prj"), name: name.trim() || "Nuevo Proyecto", description: description.trim() };
  co.projects.push(prj);
  addAudit(co, "project", "Tú (Dueño)", `Creó proyecto "${prj.name}".`);
  saveState();
  return prj;
}

// Tickets
function nextTicketCode(company) {
  const prefix = (company.name || "EMP").replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "EMP";
  const maxNum = (company.tickets || []).reduce((max, t) => {
    const m = String(t.code || "").match(/(\d+)$/);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  return `${prefix}-${maxNum + 1}`;
}

export function addTicket(companyId, data, actor = "Tú (Dueño)") {
  const co = getCompanyById(companyId);
  if (!co) return null;
  const now = new Date().toISOString();
  const ticket = {
    id: uid("tkt"),
    code: nextTicketCode(co),
    title: (data.title || "Nuevo ticket").trim(),
    description: (data.description || "").trim(),
    projectId: data.projectId || co.projects[0]?.id || null,
    assigneeId: data.assigneeId || null,
    status: data.status || "todo",
    priority: data.priority || "medium",
    checkedOutBy: null,
    createdAt: now,
    updatedAt: now,
    comments: [],
    deliverables: []
  };
  co.tickets.unshift(ticket);
  addAudit(co, "ticket", actor, `Creó ticket ${ticket.code}: "${ticket.title}".`);
  saveState();
  return ticket;
}

export function updateTicket(companyId, ticketId, patch, actor = "Tú (Dueño)") {
  const co = getCompanyById(companyId);
  if (!co) return null;
  const t = co.tickets.find((x) => x.id === ticketId);
  if (!t) return null;
  const prevStatus = t.status;
  Object.assign(t, patch, { updatedAt: new Date().toISOString() });
  if (patch.status && patch.status !== prevStatus) {
    addAudit(co, "ticket", actor, `Movió ${t.code} de ${prevStatus} → ${patch.status}.`);
  }
  saveState();
  return t;
}

export function deleteTicket(companyId, ticketId) {
  const co = getCompanyById(companyId);
  if (!co) return false;
  const t = co.tickets.find((x) => x.id === ticketId);
  co.tickets = co.tickets.filter((x) => x.id !== ticketId);
  if (t) addAudit(co, "ticket", "Tú (Dueño)", `Eliminó ticket ${t.code}.`);
  saveState();
  return true;
}

// Atomic single-owner checkout
export function checkoutTicket(companyId, ticketId, agentId) {
  const co = getCompanyById(companyId);
  if (!co) return { ok: false, reason: "Empresa no encontrada" };
  const t = co.tickets.find((x) => x.id === ticketId);
  if (!t) return { ok: false, reason: "Ticket no encontrado" };
  if (t.checkedOutBy && t.checkedOutBy !== agentId) {
    return { ok: false, reason: "Ticket bloqueado por otro agente" };
  }
  t.checkedOutBy = agentId;
  if (!t.assigneeId) t.assigneeId = agentId;
  if (t.status === "todo" || t.status === "backlog") t.status = "in_progress";
  t.updatedAt = new Date().toISOString();
  saveState();
  return { ok: true, ticket: t };
}

export function releaseTicketCheckout(companyId, ticketId, agentId) {
  const co = getCompanyById(companyId);
  if (!co) return;
  const t = co.tickets.find((x) => x.id === ticketId);
  if (t && (!agentId || t.checkedOutBy === agentId)) {
    t.checkedOutBy = null;
    saveState();
  }
}

export function addTicketComment(companyId, ticketId, { authorType, authorName, text }) {
  const co = getCompanyById(companyId);
  if (!co) return null;
  const t = co.tickets.find((x) => x.id === ticketId);
  if (!t) return null;
  const comment = {
    id: uid("cm"),
    authorType,
    authorName,
    text: String(text || "").trim(),
    createdAt: new Date().toISOString()
  };
  t.comments = t.comments || [];
  t.comments.push(comment);
  t.updatedAt = comment.createdAt;
  addAudit(co, "comment", authorName, `Comentó en ${t.code}.`);
  saveState();
  return comment;
}

export function addDeliverable(companyId, ticketId, { title, filename, format, content, createdBy }) {
  const co = getCompanyById(companyId);
  if (!co) return null;
  const t = co.tickets.find((x) => x.id === ticketId);
  if (!t) return null;
  const fmt = format === "html" ? "html" : "md";
  const safeBase = (filename || title || "entregable")
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "") || "entregable";
  const finalFilename = safeBase.endsWith("." + fmt) ? safeBase : `${safeBase}.${fmt}`;
  const artifact = {
    id: uid("art"),
    title: (title || "Entregable").trim(),
    filename: finalFilename,
    format: fmt,
    content: String(content || ""),
    createdBy: createdBy || "Agente",
    createdAt: new Date().toISOString()
  };
  t.deliverables = t.deliverables || [];
  t.deliverables.unshift(artifact);
  t.updatedAt = artifact.createdAt;
  addAudit(co, "deliverable", createdBy || "Agente", `Entregó "${artifact.title}" en ${t.code}.`);
  saveState();
  return artifact;
}

// Approvals
export function createApproval(companyId, { title, type, reason, agentId, agentName, ticketId = null, payload = null }) {
  const co = getCompanyById(companyId);
  if (!co) return null;
  const appr = {
    id: uid("apr"),
    title: (title || "Solicitud de aprobación").trim(),
    type: type || "strategy",
    reason: (reason || "").trim(),
    agentId: agentId || null,
    agentName: agentName || "Agente",
    ticketId,
    payload,
    status: "pending",
    ownerNote: "",
    createdAt: new Date().toISOString(),
    resolvedAt: null
  };
  co.approvals = co.approvals || [];
  co.approvals.unshift(appr);
  addAudit(co, "approval", appr.agentName, `Pidió aprobación: "${appr.title}".`);
  saveState();
  return appr;
}

export function resolveApproval(companyId, approvalId, decision, ownerNote = "") {
  const co = getCompanyById(companyId);
  if (!co) return null;
  const appr = (co.approvals || []).find((a) => a.id === approvalId);
  if (!appr || appr.status !== "pending") return null;

  appr.status = decision === "approved" ? "approved" : "rejected";
  appr.ownerNote = ownerNote.trim();
  appr.resolvedAt = new Date().toISOString();

  // Auto-execute approved structural payloads (hiring or budget increase)
  if (appr.status === "approved" && appr.payload) {
    if (appr.type === "hiring" && appr.payload.name) {
      addAgent(companyId, {
        name: appr.payload.name,
        role: appr.payload.role || "Especialista",
        avatar: appr.payload.avatar || "🤖",
        managerId: appr.agentId || "owner",
        monthlyBudgetUsd: appr.payload.monthlyBudgetUsd || 1.0,
        instructions: appr.payload.instructions || "Apoya al equipo en tus tickets asignados."
      });
    } else if (appr.type === "budget" && appr.payload.newBudgetUsd) {
      if (appr.agentId) {
        const ag = co.agents.find((a) => a.id === appr.agentId);
        if (ag) {
          ag.monthlyBudgetUsd = Number(appr.payload.newBudgetUsd);
          if (ag.status === "budget_paused") ag.status = "active";
        }
      }
    }
  }

  addAudit(
    co,
    "approval",
    "Tú (Dueño)",
    `${appr.status === "approved" ? "Aprobó" : "Rechazó"} "${appr.title}"${appr.ownerNote ? " — " + appr.ownerNote : ""}`
  );
  saveState();
  return appr;
}

// Cost Ledger & Governance Budget Helpers
export function recordRun(companyId, runData) {
  const co = getCompanyById(companyId);
  if (!co) return;
  co.runs = co.runs || [];
  co.runs.unshift({
    id: uid("run"),
    createdAt: new Date().toISOString(),
    ...runData
  });
  if (co.runs.length > 500) co.runs.length = 500;
  saveState();
}

function getMonthStartIso(company) {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  if (company.budgetResetAt && company.budgetResetAt > monthStart) {
    return company.budgetResetAt;
  }
  return monthStart;
}

export function getAgentMonthStats(company, agentId) {
  const since = getMonthStartIso(company);
  let costUsd = 0;
  let totalTokens = 0;
  let runsCount = 0;
  for (const r of company.runs || []) {
    if (r.agentId === agentId && r.createdAt >= since) {
      costUsd += Number(r.costUsd) || 0;
      totalTokens += Number(r.totalTokens) || 0;
      runsCount++;
    }
  }
  return { costUsd, totalTokens, runsCount };
}

export function getCompanyMonthStats(company) {
  const since = getMonthStartIso(company);
  let costUsd = 0;
  let totalTokens = 0;
  let runsCount = 0;
  for (const r of company.runs || []) {
    if (r.createdAt >= since) {
      costUsd += Number(r.costUsd) || 0;
      totalTokens += Number(r.totalTokens) || 0;
      runsCount++;
    }
  }
  return { costUsd, totalTokens, runsCount };
}

export function getBudgetStatus(spentUsd, capUsd) {
  const cap = Math.max(0.01, Number(capUsd) || 1);
  const pct = Math.min(999, (spentUsd / cap) * 100);
  if (pct >= 100) return { pct, level: "hard_pause", label: "Pausado (100%)" };
  if (pct >= 80) return { pct, level: "warn", label: "Modo crítico (80%+)" };
  return { pct, level: "ok", label: "Saludable" };
}

export function resetCompanyMonthBudget(companyId) {
  const co = getCompanyById(companyId);
  if (!co) return;
  co.budgetResetAt = new Date().toISOString();
  co.agents.forEach((a) => {
    if (a.status === "budget_paused") a.status = "active";
  });
  addAudit(co, "budget", "Tú (Dueño)", "Reinició el contador de presupuesto mensual de la empresa.");
  saveState();
}

// Export / Import (strictly company state, NEVER API keys)
export function exportStateJson() {
  return JSON.stringify(state, null, 2);
}

export function importStateJson(jsonStr) {
  const parsed = JSON.parse(jsonStr);
  if (!parsed || !Array.isArray(parsed.companies) || parsed.companies.length === 0) {
    throw new Error("Archivo JSON inválido: no contiene empresas.");
  }
  state = {
    version: 1,
    activeCompanyId: parsed.activeCompanyId || parsed.companies[0].id,
    companies: parsed.companies
  };
  saveState();
  return state;
}
