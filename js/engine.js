// Paperclip-grade Agent Heartbeat, CEO Delegation, Company Round & Autopilot Engine
import {
  getCompanyById,
  getAgentMonthStats,
  getCompanyMonthStats,
  getBudgetStatus,
  checkoutTicket,
  releaseTicketCheckout,
  addTicket,
  updateTicket,
  addTicketComment,
  addDeliverable,
  createApproval,
  recordRun,
  addAudit,
  saveState
} from "./store.js";
import { generateCompletion } from "./api.js";

let activeAbortController = null;
let isRunning = false;
let autopilotTimer = null;
let autopilotIntervalSec = 60;

export function getEngineState() {
  return {
    isRunning,
    autopilotActive: autopilotTimer !== null,
    autopilotIntervalSec
  };
}

export function stopRunning() {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  isRunning = false;
  stopAutopilot();
}

export function stopAutopilot() {
  if (autopilotTimer) {
    clearInterval(autopilotTimer);
    autopilotTimer = null;
  }
}

export function startAutopilot(companyId, intervalSec, onProgress, onFinish) {
  stopAutopilot();
  autopilotIntervalSec = Math.max(20, Number(intervalSec) || 60);
  const tick = async () => {
    if (isRunning) return;
    try {
      await runCompanyRound(companyId, onProgress);
      if (onFinish) onFinish(null);
    } catch (err) {
      if (onFinish) onFinish(err);
      if (/100%|No tienes llaves/i.test(err.message)) {
        stopAutopilot();
      }
    }
  };
  tick();
  autopilotTimer = setInterval(tick, autopilotIntervalSec * 1000);
}

// Extract structured JSON even if wrapped in markdown fences
function extractJson(text) {
  if (!text) return null;
  const trimmed = text.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function isCeoAgent(agent) {
  return agent.managerId === "owner" || /ceo|director|productor/i.test(agent.role);
}

function pickTicketForAgent(company, agent, forcedTicketId = null) {
  if (forcedTicketId) {
    return company.tickets.find((t) => t.id === forcedTicketId) || null;
  }
  const activeStatuses = new Set(["in_progress", "todo", "in_review", "backlog"]);
  // Priority 1: assigned to this agent, not done/blocked, not checked out by someone else
  const mine = company.tickets.filter(
    (t) =>
      t.assigneeId === agent.id &&
      activeStatuses.has(t.status) &&
      (!t.checkedOutBy || t.checkedOutBy === agent.id)
  );
  const rank = { in_progress: 0, todo: 1, in_review: 2, backlog: 3 };
  mine.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));
  if (mine.length > 0) return mine[0];

  // Priority 2: unassigned todo ticket
  const unassigned = company.tickets.find(
    (t) => !t.assigneeId && (t.status === "todo" || t.status === "backlog") && !t.checkedOutBy
  );
  return unassigned || null;
}

function findAgentByHint(company, hint) {
  if (!hint) return null;
  const h = String(hint).toLowerCase().trim();
  return (
    company.agents.find((a) => a.id === hint) ||
    company.agents.find((a) => a.name.toLowerCase() === h) ||
    company.agents.find((a) => a.role.toLowerCase().includes(h) || h.includes(a.role.toLowerCase())) ||
    company.agents.find((a) => a.name.toLowerCase().includes(h)) ||
    null
  );
}

export async function runAgentHeartbeat(companyId, agentId, { ticketId = null, onProgress = null, signal = null } = {}) {
  const co = getCompanyById(companyId);
  if (!co) throw new Error("Empresa no encontrada.");
  const agent = co.agents.find((a) => a.id === agentId);
  if (!agent) throw new Error("Agente no encontrado.");

  // Governance checks: Manual pause + 100% hard pause
  if (agent.status === "paused") {
    throw new Error(`${agent.name} está pausado manualmente.`);
  }

  const coStats = getCompanyMonthStats(co);
  const coBudget = getBudgetStatus(coStats.costUsd, co.monthlyBudgetUsd);
  if (coBudget.level === "hard_pause") {
    addAudit(co, "budget", "Gobernanza", "Pausa dura (100%): la empresa alcanzó su tope mensual.");
    saveState();
    throw new Error("Pausa dura: la empresa llegó al 100% de su presupuesto mensual. Súbelo o reinicia el mes en 💰 Presupuesto.");
  }

  const agStats = getAgentMonthStats(co, agent.id);
  const agBudget = getBudgetStatus(agStats.costUsd, agent.monthlyBudgetUsd);
  if (agBudget.level === "hard_pause") {
    agent.status = "budget_paused";
    addAudit(co, "budget", "Gobernanza", `Pausa dura automática: ${agent.name} llegó al 100% de su presupuesto.`);
    saveState();
    throw new Error(`Pausa dura: ${agent.name} llegó al 100% de su presupuesto mensual.`);
  }

  const ceoMode = isCeoAgent(agent);
  const targetTicket = pickTicketForAgent(co, agent, ticketId);

  if (targetTicket) {
    const lock = checkoutTicket(companyId, targetTicket.id, agent.id);
    if (!lock.ok) {
      throw new Error(`No se pudo tomar ${targetTicket.code}: ${lock.reason}`);
    }
  }

  if (onProgress) {
    onProgress(`${agent.avatar} ${agent.name} (${agent.role}) trabajando${targetTicket ? " en " + targetTicket.code : ""}...`);
  }

  const budgetWarning =
    agBudget.level === "warn" || coBudget.level === "warn"
      ? "\n⚠️ MODO CRÍTICO DE PRESUPUESTO (80%+): sé muy concreto, evita trabajo repetido y prioriza solo lo de mayor impacto."
      : "";

  const teamSummary = co.agents
    .map((a) => `- ${a.name} | Rol: ${a.role} | Estado: ${a.status} | ID: ${a.id}`)
    .join("\n");

  const boardSummary = co.tickets
    .slice(0, 12)
    .map((t) => {
      const owner = co.agents.find((a) => a.id === t.assigneeId)?.name || "Sin asignar";
      return `- ${t.code} [${t.status}] (${t.priority}) "${t.title}" → ${owner}`;
    })
    .join("\n");

  const recentComments = targetTicket?.comments?.length
    ? targetTicket.comments
        .slice(-6)
        .map((c) => `[${c.authorName}]: ${c.text}`)
        .join("\n")
    : "Sin comentarios previos.";

  const systemPrompt = `Eres ${agent.name}, ${agent.role} en la empresa "${co.name}".
META DE LA EMPRESA: ${co.goal}
TUS INSTRUCCIONES: ${agent.instructions}${budgetWarning}

Responde SIEMPRE en español natural y directo, devolviendo EXCLUSIVAMENTE un objeto JSON válido con esta estructura exacta (sin texto fuera del JSON):
{
  "summary": "Resumen corto (1-2 líneas) de lo que hiciste en este turno",
  "comment": "Actualización clara y accionable para el hilo del ticket",
  "new_status": "in_progress | in_review | done | blocked",
  "deliverable": null o {
    "title": "Título del entregable",
    "filename": "archivo.md o archivo.html",
    "format": "md o html",
    "content": "Contenido COMPLETO, real, útil y listo para usar (Markdown o HTML completo)"
  },
  "create_tickets": [
    {
      "title": "Título concreto de subtarea",
      "description": "Qué debe entregar exactamente",
      "assignee_hint": "Nombre o rol del agente del equipo",
      "priority": "high | medium | low"
    }
  ],
  "request_approval": null o {
    "title": "Decisión que requiere luz verde del Dueño",
    "type": "strategy | hiring | budget | deliverable",
    "reason": "Por qué vale la pena aprobarlo",
    "payload": null
  }
}

Reglas clave:
1. Si eres CEO y hay pocos tickets asignados al equipo, USA "create_tickets" (2 a 4 tickets reales) delegando trabajo concreto a tus subordinados (nunca te quedes solo en teoría).
2. Si trabajas en un ticket, genera un "deliverable" REAL y sustancioso (guión, plan accionable, catálogo, código HTML completo, pricing, etc.) — no pongas relleno genérico.
3. Si el Dueño dejó comentarios en el ticket, obedécelos al pie de la letra.
4. Usa "request_approval" solo cuando una decisión estratégica, contratación o cambio de presupuesto necesite aprobación del Dueño.`;

  const userPrompt = `EQUIPO ACTUAL:
${teamSummary}

TABLERO ACTUAL:
${boardSummary || "Tablero vacío."}

${
  targetTicket
    ? `TICKET ACTIVO A EJECUTAR:
Código: ${targetTicket.code}
Título: ${targetTicket.title}
Descripción: ${targetTicket.description || "Sin descripción"}
Estado actual: ${targetTicket.status}
Prioridad: ${targetTicket.priority}
Entregables previos: ${(targetTicket.deliverables || []).length}
HILO DE COMENTARIOS:
${recentComments}`
    : `No tienes un ticket asignado ahora. Como ${ceoMode ? "CEO" : agent.role}, revisa la meta de la empresa y el tablero: crea tickets estratégicos o entrega un avance clave.`
}

Ejecuta tu heartbeat ahora y responde SOLO con el JSON.`;

  let res;
  try {
    res = await generateCompletion({
      systemPrompt,
      userPrompt,
      preferredProvider: agent.provider || "auto",
      preferredModel: agent.model || "",
      maxTokens: 2000,
      signal
    });
  } finally {
    if (targetTicket) {
      releaseTicketCheckout(companyId, targetTicket.id, agent.id);
    }
  }

  // Record Cost Ledger telemetry
  recordRun(companyId, {
    agentId: agent.id,
    agentName: agent.name,
    ticketId: targetTicket?.id || null,
    ticketCode: targetTicket?.code || null,
    provider: res.provider,
    keyLabel: res.keyLabel,
    model: res.model,
    promptTokens: res.promptTokens,
    completionTokens: res.completionTokens,
    totalTokens: res.totalTokens,
    costUsd: res.costUsd,
    latencyMs: res.latencyMs,
    status: "ok"
  });

  const parsed = extractJson(res.text);
  const createdTickets = [];
  let createdDeliverable = null;
  let createdApproval = null;

  if (parsed && typeof parsed === "object") {
    const summary = parsed.summary || "Heartbeat completado.";
    const commentText = parsed.comment || summary;

    if (targetTicket) {
      addTicketComment(companyId, targetTicket.id, {
        authorType: "agent",
        authorName: `${agent.avatar} ${agent.name} (${agent.role})`,
        text: commentText
      });

      const validStatuses = new Set(["backlog", "todo", "in_progress", "in_review", "done", "blocked"]);
      if (parsed.new_status && validStatuses.has(parsed.new_status)) {
        updateTicket(companyId, targetTicket.id, { status: parsed.new_status }, agent.name);
      }

      if (parsed.deliverable && parsed.deliverable.content) {
        createdDeliverable = addDeliverable(companyId, targetTicket.id, {
          title: parsed.deliverable.title || `Entregable de ${agent.name}`,
          filename: parsed.deliverable.filename || `${targetTicket.code.toLowerCase()}.md`,
          format: parsed.deliverable.format || "md",
          content: parsed.deliverable.content,
          createdBy: `${agent.name} (${agent.role})`
        });
      }
    } else if (parsed.deliverable && parsed.deliverable.content) {
      // Create a ticket to hold standalone deliverable
      const autoTkt = addTicket(
        companyId,
        {
          title: parsed.deliverable.title || `Entrega de ${agent.name}`,
          description: summary,
          assigneeId: agent.id,
          status: "in_review",
          priority: "medium"
        },
        agent.name
      );
      if (autoTkt) {
        createdDeliverable = addDeliverable(companyId, autoTkt.id, {
          title: parsed.deliverable.title,
          filename: parsed.deliverable.filename,
          format: parsed.deliverable.format,
          content: parsed.deliverable.content,
          createdBy: `${agent.name} (${agent.role})`
        });
      }
    }

    // Real CEO / Agent ticket delegation
    if (Array.isArray(parsed.create_tickets)) {
      for (const ct of parsed.create_tickets.slice(0, 5)) {
        if (!ct || !ct.title) continue;
        const assignee = findAgentByHint(co, ct.assignee_hint);
        const newTkt = addTicket(
          companyId,
          {
            title: ct.title,
            description: ct.description || "",
            projectId: targetTicket?.projectId || co.projects[0]?.id || null,
            assigneeId: assignee ? assignee.id : null,
            status: "todo",
            priority: ["high", "medium", "low"].includes(ct.priority) ? ct.priority : "medium"
          },
          agent.name
        );
        if (newTkt) createdTickets.push(newTkt);
      }
    }

    // Real Approval Gate request
    if (parsed.request_approval && parsed.request_approval.title) {
      createdApproval = createApproval(companyId, {
        title: parsed.request_approval.title,
        type: parsed.request_approval.type || "strategy",
        reason: parsed.request_approval.reason || "",
        agentId: agent.id,
        agentName: `${agent.avatar} ${agent.name}`,
        ticketId: targetTicket?.id || null,
        payload: parsed.request_approval.payload || null
      });
    }

    addAudit(
      co,
      "heartbeat",
      agent.name,
      `${summary} (${res.keyLabel} · ${res.model} · ${(res.latencyMs / 1000).toFixed(1)}s · ${res.totalTokens} tok)`
    );
    saveState();

    return {
      agent,
      ticket: targetTicket,
      summary,
      telemetry: res,
      createdTickets,
      createdDeliverable,
      createdApproval
    };
  } else {
    // Graceful fallback if model returned plain text instead of JSON
    if (targetTicket) {
      addTicketComment(companyId, targetTicket.id, {
        authorType: "agent",
        authorName: `${agent.avatar} ${agent.name} (${agent.role})`,
        text: res.text.slice(0, 2000)
      });
    }
    addAudit(
      co,
      "heartbeat",
      agent.name,
      `Respondió en texto libre (${res.keyLabel} · ${(res.latencyMs / 1000).toFixed(1)}s · ${res.totalTokens} tok)`
    );
    saveState();
    return {
      agent,
      ticket: targetTicket,
      summary: "Avance registrado en comentarios.",
      telemetry: res,
      createdTickets: [],
      createdDeliverable: null,
      createdApproval: null
    };
  }
}

// Topological org order: CEO / top-level first, then reports
function sortOrgOrder(agents) {
  const ordered = [];
  const visited = new Set();
  function visit(managerId) {
    const children = agents.filter((a) => (a.managerId || "owner") === managerId && !visited.has(a.id));
    for (const c of children) {
      visited.add(c.id);
      ordered.push(c);
      visit(c.id);
    }
  }
  visit("owner");
  for (const a of agents) {
    if (!visited.has(a.id)) ordered.push(a);
  }
  return ordered;
}

export async function runCompanyRound(companyId, onProgress = null) {
  if (isRunning) throw new Error("Ya hay una ronda en ejecución.");
  const co = getCompanyById(companyId);
  if (!co) throw new Error("Empresa no encontrada.");

  isRunning = true;
  activeAbortController = new AbortController();
  const signal = activeAbortController.signal;
  const results = [];

  try {
    const orderedAgents = sortOrgOrder(co.agents).filter((a) => a.status === "active");
    if (orderedAgents.length === 0) {
      throw new Error("No hay agentes activos en esta empresa.");
    }

    for (let i = 0; i < orderedAgents.length; i++) {
      if (signal.aborted) break;
      const ag = orderedAgents[i];
      if (onProgress) {
        onProgress(`[${i + 1}/${orderedAgents.length}] ${ag.avatar} ${ag.name} (${ag.role}) ejecutando heartbeat...`);
      }
      try {
        const r = await runAgentHeartbeat(companyId, ag.id, { onProgress, signal });
        results.push(r);
      } catch (err) {
        if (signal.aborted) break;
        addAudit(co, "error", ag.name, `Error en heartbeat: ${err.message}`);
        saveState();
        if (/No tienes llaves|100%/i.test(err.message)) {
          throw err;
        }
      }
    }
    return results;
  } finally {
    isRunning = false;
    activeAbortController = null;
  }
}
