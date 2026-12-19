// Empresa IA — Complete Interactive Control Plane UI + PWA Controller
import {
  getState,
  getActiveCompany,
  setActiveCompany,
  createCompany,
  updateCompany,
  deleteCompany,
  addAgent,
  updateAgent,
  toggleAgentPause,
  fireAgent,
  addProject,
  addTicket,
  updateTicket,
  deleteTicket,
  addTicketComment,
  resolveApproval,
  getAgentMonthStats,
  getCompanyMonthStats,
  getBudgetStatus,
  resetCompanyMonthBudget,
  exportStateJson,
  importStateJson,
  subscribe,
  TICKET_STATUSES,
  PRIORITIES
} from "./store.js";
import { COMPANY_TEMPLATES } from "./templates.js";
import {
  loadApiKeys,
  saveApiKeys,
  countConfiguredKeys,
  testAllKeys,
  GROQ_DEFAULT_MODELS,
  GEMINI_DEFAULT_MODELS
} from "./api.js";
import {
  runAgentHeartbeat,
  runCompanyRound,
  startAutopilot,
  stopAutopilot,
  stopRunning,
  getEngineState
} from "./engine.js";
import { escapeHtml, renderMarkdown } from "./markdown.js";

let currentView = "dashboard";
let boardStatusFilter = "all";
let boardProjectFilter = "all";
let auditFilter = "all";
let activeModalTicketId = null;
let deferredInstallPrompt = null;

const VIEW_TITLES = {
  dashboard: "Panel",
  board: "Tablero y Tickets",
  org: "Organigrama",
  approvals: "Aprobaciones",
  budget: "Presupuesto y Costos",
  activity: "Actividad y Respaldo"
};

// PWA Service Worker & Install Prompt
function initPwa() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch((e) => {
      console.warn("SW registration skipped:", e);
    });
  }

  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  if (isStandalone) {
    document.querySelectorAll(".install-pwa-btn").forEach((el) => el.classList.add("hidden"));
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    document.querySelectorAll(".install-pwa-btn").forEach((el) => el.classList.remove("hidden"));
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    document.querySelectorAll(".install-pwa-btn").forEach((el) => el.classList.add("hidden"));
    showToast("📲 Empresa IA instalada en tu pantalla de inicio.", "ok");
  });
}

async function handleInstallPwa() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (choice?.outcome === "accepted") {
      showToast("📲 Instalando Empresa IA...", "ok");
    }
  } else {
    showToast("En Chrome toca ⋮ → Instalar app (o Agregar a pantalla principal).", "warn", 5000);
  }
}

// Toast helper
function showToast(msg, type = "ok", duration = 3200) {
  const host = document.getElementById("toast-container");
  if (!host) return;
  const el = document.createElement("div");
  el.className = "toast " + type;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), duration);
}

function fmtUsd(n) {
  const v = Number(n) || 0;
  return "$" + (v < 0.01 && v > 0 ? v.toFixed(4) : v.toFixed(2));
}

function fmtTime(iso) {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" }) +
      " · " +
      d.toLocaleDateString("es-MX", { day: "2-digit", month: "short" });
  } catch {
    return "";
  }
}

function statusMeta(id) {
  return TICKET_STATUSES.find((s) => s.id === id) || TICKET_STATUSES[0];
}

function priorityMeta(id) {
  return PRIORITIES.find((p) => p.id === id) || PRIORITIES[1];
}

function setLiveBanner(text) {
  const banner = document.getElementById("live-banner");
  const txt = document.getElementById("live-banner-text");
  if (!banner || !txt) return;
  if (text) {
    txt.textContent = text;
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }
}

// Update header, selectors, API dots, and badges
function syncChrome() {
  const state = getState();
  const co = getActiveCompany();
  const keyCounts = countConfiguredKeys();

  const optionsHtml = state.companies
    .map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === co.id ? "selected" : ""}>${escapeHtml(c.icon || "🏢")} ${escapeHtml(c.name)}</option>`)
    .join("");

  const deskSel = document.getElementById("desktop-company-select");
  const mobSel = document.getElementById("mobile-company-select");
  if (deskSel) deskSel.innerHTML = optionsHtml;
  if (mobSel) mobSel.innerHTML = optionsHtml;

  const titleEl = document.getElementById("topbar-title");
  if (titleEl) titleEl.textContent = VIEW_TITLES[currentView] || "Empresa IA";

  // API dots
  const apiOk = keyCounts.total > 0;
  ["sidebar-api-dot", "topbar-api-dot"].forEach((id) => {
    const dot = document.getElementById(id);
    if (dot) dot.classList.toggle("ok", apiOk);
  });
  const apiLbl = document.getElementById("topbar-api-label");
  if (apiLbl) apiLbl.textContent = apiOk ? `APIs (${keyCounts.total})` : "APIs";

  // Badges
  const pendingAppr = (co.approvals || []).filter((a) => a.status === "pending").length;
  ["badge-approvals-desktop", "badge-approvals-mobile"].forEach((id) => {
    const b = document.getElementById(id);
    if (!b) return;
    b.textContent = String(pendingAppr);
    b.classList.toggle("hidden", pendingAppr === 0);
  });

  const openTickets = (co.tickets || []).filter((t) => t.status !== "done").length;
  const bBoard = document.getElementById("badge-board-desktop");
  if (bBoard) {
    bBoard.textContent = String(openTickets);
    bBoard.classList.toggle("hidden", openTickets === 0);
  }

  // Nav active state
  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === currentView);
  });

  // Run round button state
  const eng = getEngineState();
  const runBtn = document.getElementById("btn-run-round");
  if (runBtn) {
    runBtn.disabled = eng.isRunning;
    runBtn.innerHTML = eng.isRunning ? "<span>⏳ Corriendo…</span>" : "<span>⚡ Ronda</span>";
  }
}

// Main View Renderer
function renderView() {
  syncChrome();
  const container = document.getElementById("view-container");
  if (!container) return;
  const co = getActiveCompany();

  switch (currentView) {
    case "dashboard":
      container.innerHTML = renderDashboard(co);
      break;
    case "board":
      container.innerHTML = renderBoard(co);
      break;
    case "org":
      container.innerHTML = renderOrg(co);
      break;
    case "approvals":
      container.innerHTML = renderApprovals(co);
      break;
    case "budget":
      container.innerHTML = renderBudget(co);
      break;
    case "activity":
      container.innerHTML = renderActivity(co);
      break;
  }

  // Keep ticket detail modal fresh if open
  if (activeModalTicketId) {
    const t = co.tickets.find((x) => x.id === activeModalTicketId);
    if (t) openTicketDetailModal(t.id, true);
  }
}

function renderDashboard(co) {
  const keyCounts = countConfiguredKeys();
  const eng = getEngineState();
  const activeAgents = co.agents.filter((a) => a.status === "active").length;
  const doneTickets = co.tickets.filter((t) => t.status === "done").length;
  const openTickets = co.tickets.length - doneTickets;
  const pendingAppr = (co.approvals || []).filter((a) => a.status === "pending").length;
  const coStats = getCompanyMonthStats(co);
  const coBudget = getBudgetStatus(coStats.costUsd, co.monthlyBudgetUsd);
  const fillCls = coBudget.level === "hard_pause" ? "danger" : coBudget.level === "warn" ? "warn" : "";

  const latestRuns = (co.runs || []).slice(0, 6);
  const currentUrl = window.location.href.split("#")[0];

  return `
    ${keyCounts.total === 0 ? `
      <div class="notice-box warn">
        <strong>🔑 Paso 1 para arrancar (15 segundos):</strong>
        <span>Pega tus llaves gratis de <b>Groq</b> o <b>Gemini</b> en <b>⚙️ APIs</b>. Se guardan solo en tu navegador, jamás se suben a GitHub.</span>
        <div><button class="btn btn-primary btn-xs" data-action="open-api-modal">⚙️ Pegar llaves gratis ahora</button></div>
      </div>
    ` : ""}

    <section class="goal-hero">
      <div class="card-header" style="margin-bottom:4px">
        <span class="micro-label" style="margin:0">META DE ${escapeHtml(co.name.toUpperCase())}</span>
        <button class="btn btn-ghost btn-xs" data-action="edit-company-goal">✏️ Editar meta</button>
      </div>
      <div class="goal-text">${escapeHtml(co.goal)}</div>
      <div class="action-bar">
        <button class="btn btn-primary btn-sm" data-action="run-round" ${eng.isRunning ? "disabled" : ""}>⚡ Correr Ronda de Empresa</button>
        ${eng.autopilotActive
          ? `<button class="btn btn-danger btn-sm" data-action="stop-run">⏹ Detener Auto-piloto (${eng.autopilotIntervalSec}s)</button>`
          : `<button class="btn btn-secondary btn-sm" data-action="toggle-autopilot">⏱️ Auto-piloto (60s)</button>`
        }
        <button class="btn btn-secondary btn-sm" data-action="open-new-ticket">➕ Ticket</button>
      </div>
    </section>

    <section class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">Agentes Activos</span>
        <span class="kpi-val">${activeAgents} / ${co.agents.length}</span>
        <span class="kpi-sub">Organigrama listo</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Tickets</span>
        <span class="kpi-val">${doneTickets} / ${co.tickets.length}</span>
        <span class="kpi-sub">${openTickets} en curso o pendientes</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Presupuesto Mes</span>
        <span class="kpi-val">${fmtUsd(coStats.costUsd)}</span>
        <div class="progress-track"><div class="progress-fill ${fillCls}" style="width:${Math.min(100, coBudget.pct)}%"></div></div>
        <span class="kpi-sub">de ${fmtUsd(co.monthlyBudgetUsd)} (${Math.round(coBudget.pct)}%)</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Aprobaciones</span>
        <span class="kpi-val" style="color:${pendingAppr > 0 ? "var(--amber)" : "var(--green)"}">${pendingAppr}</span>
        <span class="kpi-sub">${pendingAppr > 0 ? "Esperando tu luz verde" : "Todo al corriente"}</span>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">📡 Telemetría de APIs en vivo</h2>
          <p class="card-sub">Últimas respuestas de tus llaves gratis (rotación automática)</p>
        </div>
        <button class="btn btn-ghost btn-xs" data-view="budget">Ver todo →</button>
      </div>
      ${latestRuns.length === 0
        ? `<div class="empty-state">Todavía no corre ningún heartbeat. Toca <b>⚡ Correr Ronda de Empresa</b> arriba para ver a tu equipo trabajar.</div>`
        : `<div class="feed-list">
            ${latestRuns.map((r) => `
              <div class="feed-item">
                <div class="feed-top">
                  <strong>${escapeHtml(r.agentName)} ${r.ticketCode ? "· " + escapeHtml(r.ticketCode) : ""}</strong>
                  <span class="telemetry-pill">${escapeHtml(r.keyLabel)} · ${(r.latencyMs / 1000).toFixed(1)}s · ${r.totalTokens} tok</span>
                </div>
                <div class="card-sub">${escapeHtml(r.model)} · ref ${fmtUsd(r.costUsd)} · ${fmtTime(r.createdAt)}</div>
              </div>
            `).join("")}
          </div>`
      }
    </section>

    <section class="notice-box">
      <strong>📱 Úsalo también adentro de Cielo sin que se caiga jamás:</strong>
      <span>Copia este link y pégalo en <b>Cielo → ⋮ → 🏢 Paperclip → 🔗 URL</b>, o instálalo en tu cel con <b>📲 Instalar</b>.</span>
      <div class="action-bar">
        <code class="md-inline" style="word-break:break-all">${escapeHtml(currentUrl)}</code>
        <button class="btn btn-secondary btn-xs" data-action="copy-app-url">📋 Copiar URL</button>
      </div>
    </section>
  `;
}

function renderBoard(co) {
  const filtered = (co.tickets || []).filter((t) => {
    if (boardStatusFilter !== "all" && t.status !== boardStatusFilter) return false;
    if (boardProjectFilter !== "all" && t.projectId !== boardProjectFilter) return false;
    return true;
  });

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">📋 Tablero de Tickets</h2>
          <p class="card-sub">Toca cualquier ticket para comentar, cambiar estado o descargar entregables</p>
        </div>
        <div class="action-bar">
          <button class="btn btn-secondary btn-xs" data-action="open-new-project">➕ Proyecto</button>
          <button class="btn btn-primary btn-xs" data-action="open-new-ticket">➕ Ticket</button>
        </div>
      </div>

      <div class="chip-row" style="margin-bottom:8px">
        <button class="chip ${boardProjectFilter === "all" ? "active" : ""}" data-filter-project="all">Todos los proyectos</button>
        ${(co.projects || []).map((p) => `
          <button class="chip ${boardProjectFilter === p.id ? "active" : ""}" data-filter-project="${escapeHtml(p.id)}">📁 ${escapeHtml(p.name)}</button>
        `).join("")}
      </div>

      <div class="chip-row">
        <button class="chip ${boardStatusFilter === "all" ? "active" : ""}" data-filter-status="all">Todos (${co.tickets.length})</button>
        ${TICKET_STATUSES.map((s) => {
          const cnt = co.tickets.filter((t) => t.status === s.id).length;
          return `<button class="chip ${boardStatusFilter === s.id ? "active" : ""}" data-filter-status="${s.id}">${s.label} (${cnt})</button>`;
        }).join("")}
      </div>
    </section>

    <section class="ticket-list">
      ${filtered.length === 0
        ? `<div class="empty-state">No hay tickets en este filtro. Crea uno con <b>➕ Ticket</b> o corre una ronda del CEO para que delegue tareas.</div>`
        : filtered.map((t) => {
            const st = statusMeta(t.status);
            const pr = priorityMeta(t.priority);
            const ag = co.agents.find((a) => a.id === t.assigneeId);
            const prj = co.projects.find((p) => p.id === t.projectId);
            const delivCount = (t.deliverables || []).length;
            const commCount = (t.comments || []).length;
            return `
              <article class="ticket-card" data-open-ticket="${escapeHtml(t.id)}">
                <div class="ticket-top">
                  <span class="ticket-title"><span class="mono" style="color:var(--cyan)">${escapeHtml(t.code)}</span> · ${escapeHtml(t.title)}</span>
                  <span class="badge ${st.badge}">${st.label}</span>
                </div>
                ${t.description ? `<div class="ticket-desc-preview">${escapeHtml(t.description)}</div>` : ""}
                <div class="ticket-meta">
                  <span class="badge ${pr.badge}">${pr.label}</span>
                  <span>${ag ? escapeHtml(ag.avatar + " " + ag.name) : "👤 Sin asignar"}</span>
                  ${prj ? `<span>📁 ${escapeHtml(prj.name)}</span>` : ""}
                  ${delivCount > 0 ? `<span class="badge badge-ok">📄 ${delivCount} entregable${delivCount > 1 ? "s" : ""}</span>` : ""}
                  ${commCount > 0 ? `<span>💬 ${commCount}</span>` : ""}
                </div>
              </article>
            `;
          }).join("")
      }
    </section>
  `;
}

function renderOrgNode(co, agent) {
  const stats = getAgentMonthStats(co, agent.id);
  const b = getBudgetStatus(stats.costUsd, agent.monthlyBudgetUsd);
  const fillCls = b.level === "hard_pause" ? "danger" : b.level === "warn" ? "warn" : "";
  const isPaused = agent.status === "paused" || agent.status === "budget_paused";
  const children = co.agents.filter((a) => a.managerId === agent.id);
  const assignedCount = co.tickets.filter((t) => t.assigneeId === agent.id && t.status !== "done").length;

  return `
    <div class="org-node-wrap">
      <div class="org-card ${isPaused ? "paused-card" : ""}">
        <div class="org-head">
          <div class="org-identity">
            <div class="agent-avatar">${escapeHtml(agent.avatar || "🤖")}</div>
            <div>
              <div class="org-name">${escapeHtml(agent.name)}</div>
              <div class="org-role">${escapeHtml(agent.role)} · ${assignedCount} ticket${assignedCount === 1 ? "" : "s"}</div>
            </div>
          </div>
          <div class="action-bar">
            ${agent.status === "budget_paused"
              ? `<span class="badge badge-red">⛔ Pausa 100%</span>`
              : agent.status === "paused"
                ? `<span class="badge badge-amber">⏸ Pausado</span>`
                : b.level === "warn"
                  ? `<span class="badge badge-amber">⚠️ 80%+</span>`
                  : `<span class="badge badge-ok">● Activo</span>`
            }
          </div>
        </div>

        <div style="margin-top:8px">
          <div class="feed-top" style="font-size:11px;color:var(--text-dim)">
            <span>Presupuesto: ${fmtUsd(stats.costUsd)} / ${fmtUsd(agent.monthlyBudgetUsd)} (${Math.round(b.pct)}%)</span>
            <span class="mono">${escapeHtml(agent.model || "auto")}</span>
          </div>
          <div class="progress-track"><div class="progress-fill ${fillCls}" style="width:${Math.min(100, b.pct)}%"></div></div>
        </div>

        <div class="org-actions">
          <button class="btn btn-primary btn-xs" data-run-agent="${escapeHtml(agent.id)}" ${isPaused ? "disabled" : ""}>▶ Heartbeat</button>
          <button class="btn btn-secondary btn-xs" data-edit-agent="${escapeHtml(agent.id)}">✏️ Editar</button>
          <button class="btn btn-secondary btn-xs" data-toggle-pause="${escapeHtml(agent.id)}">${isPaused ? "▶ Reanudar" : "⏸ Pausar"}</button>
          <button class="btn btn-danger btn-xs" data-fire-agent="${escapeHtml(agent.id)}">🗑️</button>
        </div>
      </div>

      ${children.length > 0 ? `
        <div class="org-children">
          ${children.map((c) => renderOrgNode(co, c)).join("")}
        </div>
      ` : ""}
    </div>
  `;
}

function renderOrg(co) {
  const roots = co.agents.filter((a) => !a.managerId || a.managerId === "owner" || !co.agents.some((x) => x.id === a.managerId));
  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">🌳 Organigrama Real</h2>
          <p class="card-sub">Jerarquía estricta de reporte, presupuesto individual y heartbeat directo</p>
        </div>
        <button class="btn btn-primary btn-xs" data-action="open-new-agent">➕ Contratar Agente</button>
      </div>

      <div class="org-tree">
        <div class="org-card owner-card">
          <div class="org-identity">
            <div class="agent-avatar">👑</div>
            <div>
              <div class="org-name">Tú (Consejo / Dueño)</div>
              <div class="org-role">Autoridad máxima · Apruebas planes, presupuesto y contrataciones</div>
            </div>
          </div>
        </div>

        <div class="org-children">
          ${roots.length === 0
            ? `<div class="empty-state">No hay agentes. Contrata a tu CEO con <b>➕ Contratar Agente</b>.</div>`
            : roots.map((r) => renderOrgNode(co, r)).join("")
          }
        </div>
      </div>
    </section>
  `;
}

function renderApprovals(co) {
  const pending = (co.approvals || []).filter((a) => a.status === "pending");
  const resolved = (co.approvals || []).filter((a) => a.status !== "pending").slice(0, 20);

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">✅ Centro de Aprobaciones</h2>
          <p class="card-sub">Tú mandas: ninguna estrategia mayor, contratación o gasto extra pasa sin tu OK</p>
        </div>
      </div>

      ${pending.length === 0
        ? `<div class="empty-state">No hay solicitudes pendientes. Cuando tu CEO o equipo propongan un plan grande o contratación, aparecerá aquí.</div>`
        : `<div class="ticket-list">
            ${pending.map((a) => `
              <div class="org-card" style="border-color:rgba(245,158,11,0.45)">
                <div class="ticket-top">
                  <span class="ticket-title">${escapeHtml(a.title)}</span>
                  <span class="badge badge-amber">${escapeHtml(a.type)}</span>
                </div>
                <p class="card-sub" style="margin:4px 0 8px">Solicitado por <b>${escapeHtml(a.agentName)}</b> · ${fmtTime(a.createdAt)}</p>
                <p style="margin:0 0 10px">${escapeHtml(a.reason || "Sin detalle adicional.")}</p>
                <input type="text" class="text-input" id="appr-note-${escapeHtml(a.id)}" placeholder="Nota opcional para el agente (ej. 'Dale, enfócate en celular')..." style="margin-bottom:8px" />
                <div class="action-bar">
                  <button class="btn btn-success btn-xs" data-resolve-approval="${escapeHtml(a.id)}" data-decision="approved">✅ Aprobar</button>
                  <button class="btn btn-primary btn-xs" data-resolve-approval="${escapeHtml(a.id)}" data-decision="approved_run">✅ Aprobar y despertar agente</button>
                  <button class="btn btn-danger btn-xs" data-resolve-approval="${escapeHtml(a.id)}" data-decision="rejected">❌ Rechazar</button>
                </div>
              </div>
            `).join("")}
          </div>`
      }
    </section>

    ${resolved.length > 0 ? `
      <section class="card">
        <h3 class="card-title" style="margin-bottom:10px">Historial de decisiones</h3>
        <div class="feed-list">
          ${resolved.map((a) => `
            <div class="feed-item">
              <div class="feed-top">
                <strong>${escapeHtml(a.title)}</strong>
                <span class="badge ${a.status === "approved" ? "badge-ok" : "badge-red"}">${a.status === "approved" ? "✅ Aprobado" : "❌ Rechazado"}</span>
              </div>
              <div class="card-sub">${escapeHtml(a.agentName)} · ${fmtTime(a.resolvedAt)}${a.ownerNote ? " · Nota: " + escapeHtml(a.ownerNote) : ""}</div>
            </div>
          `).join("")}
        </div>
      </section>
    ` : ""}
  `;
}

function renderBudget(co) {
  const coStats = getCompanyMonthStats(co);
  const coBudget = getBudgetStatus(coStats.costUsd, co.monthlyBudgetUsd);
  const fillCls = coBudget.level === "hard_pause" ? "danger" : coBudget.level === "warn" ? "warn" : "";

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">💰 Presupuesto y Gobernanza</h2>
          <p class="card-sub">Alerta automática al 80% · Pausa dura automática al 100% (costo de referencia en tier gratis)</p>
        </div>
        <div class="action-bar">
          <button class="btn btn-secondary btn-xs" data-action="raise-company-budget">+ $2.00 tope</button>
          <button class="btn btn-warn btn-xs" data-action="reset-month-budget">🔄 Reiniciar mes</button>
        </div>
      </div>

      <div class="feed-top" style="margin-bottom:4px">
        <strong>Empresa: ${fmtUsd(coStats.costUsd)} / ${fmtUsd(co.monthlyBudgetUsd)}</strong>
        <span class="badge ${coBudget.level === "hard_pause" ? "badge-red" : coBudget.level === "warn" ? "badge-amber" : "badge-ok"}">${coBudget.label} (${Math.round(coBudget.pct)}%)</span>
      </div>
      <div class="progress-track"><div class="progress-fill ${fillCls}" style="width:${Math.min(100, coBudget.pct)}%"></div></div>
      <div class="card-sub" style="margin-top:6px">${coStats.runsCount} ejecuciones este mes · ${coStats.totalTokens.toLocaleString("es-MX")} tokens totales</div>
    </section>

    <section class="card">
      <h3 class="card-title" style="margin-bottom:10px">Presupuesto por agente</h3>
      <div class="feed-list">
        ${co.agents.map((a) => {
          const st = getAgentMonthStats(co, a.id);
          const b = getBudgetStatus(st.costUsd, a.monthlyBudgetUsd);
          const cls = b.level === "hard_pause" ? "danger" : b.level === "warn" ? "warn" : "";
          return `
            <div class="feed-item">
              <div class="feed-top">
                <strong>${escapeHtml(a.avatar + " " + a.name)} <span style="color:var(--text-dim);font-weight:400">(${escapeHtml(a.role)})</span></strong>
                <div class="action-bar">
                  <span class="mono">${fmtUsd(st.costUsd)} / ${fmtUsd(a.monthlyBudgetUsd)}</span>
                  <button class="btn btn-secondary btn-xs" data-raise-agent-budget="${escapeHtml(a.id)}">+ $1</button>
                </div>
              </div>
              <div class="progress-track"><div class="progress-fill ${cls}" style="width:${Math.min(100, b.pct)}%"></div></div>
              <div class="card-sub">${st.runsCount} runs · ${st.totalTokens.toLocaleString("es-MX")} tokens · ${b.label}</div>
            </div>
          `;
        }).join("")}
      </div>
    </section>

    <section class="card">
      <h3 class="card-title" style="margin-bottom:10px">📒 Cost Ledger (Historial de APIs)</h3>
      ${(co.runs || []).length === 0
        ? `<div class="empty-state">Aún no hay llamadas registradas.</div>`
        : `<div class="feed-list">
            ${co.runs.slice(0, 30).map((r) => `
              <div class="feed-item">
                <div class="feed-top">
                  <strong>${escapeHtml(r.agentName)} ${r.ticketCode ? "· " + escapeHtml(r.ticketCode) : ""}</strong>
                  <span class="telemetry-pill">${escapeHtml(r.keyLabel)} · ${(r.latencyMs / 1000).toFixed(1)}s</span>
                </div>
                <div class="card-sub">${escapeHtml(r.model)} · ${r.promptTokens} in / ${r.completionTokens} out (${r.totalTokens} tok) · ref ${fmtUsd(r.costUsd)} · ${fmtTime(r.createdAt)}</div>
              </div>
            `).join("")}
          </div>`
      }
    </section>
  `;
}

function renderActivity(co) {
  const types = [
    { id: "all", label: "Todo" },
    { id: "heartbeat", label: "Heartbeats" },
    { id: "ticket", label: "Tickets" },
    { id: "deliverable", label: "Entregables" },
    { id: "approval", label: "Aprobaciones" },
    { id: "budget", label: "Presupuesto" },
    { id: "error", label: "Errores" }
  ];
  const logs = (co.audit || []).filter((l) => auditFilter === "all" || l.type === auditFilter);

  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">💾 Respaldo JSON (sin llaves)</h2>
          <p class="card-sub">Guarda o restaura todas tus empresas, tickets y entregables en 1 toque</p>
        </div>
        <div class="action-bar">
          <button class="btn btn-secondary btn-xs" data-action="export-json">📤 Exportar JSON</button>
          <button class="btn btn-secondary btn-xs" data-action="import-json">📥 Importar JSON</button>
          <input type="file" id="import-json-file" accept=".json,application/json" class="hidden" />
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <h2 class="card-title">📜 Registro de Auditoría</h2>
      </div>
      <div class="chip-row" style="margin-bottom:10px">
        ${types.map((t) => `<button class="chip ${auditFilter === t.id ? "active" : ""}" data-filter-audit="${t.id}">${t.label}</button>`).join("")}
      </div>
      ${logs.length === 0
        ? `<div class="empty-state">Sin eventos en este filtro.</div>`
        : `<div class="feed-list">
            ${logs.slice(0, 60).map((l) => `
              <div class="feed-item">
                <div class="feed-top">
                  <strong>${escapeHtml(l.actor)}</strong>
                  <span class="badge ${l.type === "error" ? "badge-red" : l.type === "deliverable" ? "badge-ok" : "badge-neutral"}">${escapeHtml(l.type)}</span>
                </div>
                <div>${escapeHtml(l.message)}</div>
                <div class="card-sub">${fmtTime(l.createdAt)}</div>
              </div>
            `).join("")}
          </div>`
      }
    </section>
  `;
}

// Modal helpers
function openModal(html) {
  const backdrop = document.getElementById("modal-backdrop");
  const container = document.getElementById("modal-container");
  container.innerHTML = html;
  backdrop.classList.remove("hidden");
  container.classList.remove("hidden");
}

function closeModal() {
  activeModalTicketId = null;
  document.getElementById("modal-backdrop")?.classList.add("hidden");
  document.getElementById("modal-container")?.classList.add("hidden");
}

function openApiModal() {
  const k = loadApiKeys();
  openModal(`
    <div class="modal-header">
      <h2 class="modal-title">⚙️ Configurar APIs Gratis (BYOK)</h2>
      <button class="icon-btn icon-btn-sm" data-action="close-modal">✕</button>
    </div>
    <div class="modal-body">
      <div class="notice-box">
        <strong>🔒 100% privadas en tu celular:</strong>
        <span>Tus llaves se guardan solo en <code>localStorage</code> de tu navegador. Jamás se suben al repo ni se incluyen al exportar JSON.</span>
      </div>

      <div class="form-group">
        <label class="form-label">Llaves de Groq (1 a 10, una por línea — rotación automática)</label>
        <textarea id="api-groq-keys" class="textarea-input mono" rows="4" placeholder="gsk_...
gsk_...">${escapeHtml(k.groqKeys.join("\n"))}</textarea>
        <span class="form-help">Modelos: ${GROQ_DEFAULT_MODELS.slice(0, 3).join(", ")} · Si una tarda o se satura, brinca automático y descansa 60s.</span>
      </div>

      <div class="form-group">
        <label class="form-label">Llaves de Gemini (una por línea)</label>
        <textarea id="api-gemini-keys" class="textarea-input mono" rows="2" placeholder="AIza...">${escapeHtml(k.geminiKeys.join("\n"))}</textarea>
        <span class="form-help">Modelos: ${GEMINI_DEFAULT_MODELS.slice(0, 2).join(", ")} (sin errores de thinkingBudget).</span>
      </div>

      <div class="form-group">
        <label class="form-label">Llave de OpenRouter (opcional)</label>
        <input id="api-openrouter-key" type="password" class="text-input mono" placeholder="sk-or-..." value="${escapeHtml(k.openRouterKey)}" />
      </div>

      <div id="api-test-results" class="feed-list"></div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary btn-sm" id="btn-test-keys" data-action="test-api-keys">🧪 Probar llaves</button>
      <button class="btn btn-primary btn-sm" data-action="save-api-keys">💾 Guardar</button>
    </div>
  `);
}

function openCompanyModal() {
  const state = getState();
  const active = getActiveCompany();
  openModal(`
    <div class="modal-header">
      <h2 class="modal-title">🏢 Gestionar Empresas</h2>
      <button class="icon-btn icon-btn-sm" data-action="close-modal">✕</button>
    </div>
    <div class="modal-body">
      <div class="form-group">
        <label class="form-label">Crear nueva empresa desde plantilla</label>
        <input id="new-co-name" class="text-input" placeholder="Nombre de tu empresa (opcional)..." />
        <div class="ticket-list" style="margin-top:8px">
          ${COMPANY_TEMPLATES.map((t) => `
            <div class="feed-item" style="flex-direction:row;align-items:center;justify-content:space-between">
              <div>
                <strong>${t.icon} ${escapeHtml(t.name)}</strong>
                <div class="card-sub">${escapeHtml(t.tagline)}</div>
              </div>
              <button class="btn btn-primary btn-xs" data-create-company="${escapeHtml(t.id)}">Crear</button>
            </div>
          `).join("")}
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Tus empresas actuales (${state.companies.length})</label>
        <div class="feed-list">
          ${state.companies.map((c) => `
            <div class="feed-item" style="flex-direction:row;align-items:center;justify-content:space-between">
              <div>
                <strong>${escapeHtml(c.icon || "🏢")} ${escapeHtml(c.name)}</strong> ${c.id === active.id ? '<span class="badge badge-ok">Activa</span>' : ""}
                <div class="card-sub">${c.agents.length} agentes · ${c.tickets.length} tickets</div>
              </div>
              <div class="action-bar">
                ${c.id !== active.id ? `<button class="btn btn-secondary btn-xs" data-switch-company="${escapeHtml(c.id)}">Abrir</button>` : ""}
                ${state.companies.length > 1 ? `<button class="btn btn-danger btn-xs" data-delete-company="${escapeHtml(c.id)}">🗑️</button>` : ""}
              </div>
            </div>
          `).join("")}
        </div>
      </div>
    </div>
  `);
}

function openAgentModal(agentId = null) {
  const co = getActiveCompany();
  const ag = agentId ? co.agents.find((a) => a.id === agentId) : null;
  const managerOptions = [
    `<option value="owner" ${(!ag || ag.managerId === "owner") ? "selected" : ""}>👑 Tú (Consejo / Dueño)</option>`,
    ...co.agents
      .filter((x) => !ag || x.id !== ag.id)
      .map((x) => `<option value="${escapeHtml(x.id)}" ${ag?.managerId === x.id ? "selected" : ""}>${escapeHtml(x.avatar + " " + x.name + " (" + x.role + ")")}</option>`)
  ].join("");

  openModal(`
    <div class="modal-header">
      <h2 class="modal-title">${ag ? "✏️ Editar Agente" : "➕ Contratar Nuevo Agente"}</h2>
      <button class="icon-btn icon-btn-sm" data-action="close-modal">✕</button>
    </div>
    <div class="modal-body">
      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label">Nombre</label>
          <input id="ag-name" class="text-input" value="${escapeHtml(ag?.name || "")}" placeholder="Ej. Sofía" />
        </div>
        <div class="form-group">
          <label class="form-label">Emoji Avatar</label>
          <input id="ag-avatar" class="text-input" value="${escapeHtml(ag?.avatar || "🤖")}" />
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label">Rol</label>
          <input id="ag-role" class="text-input" value="${escapeHtml(ag?.role || "")}" placeholder="Ej. CTO / Dev" />
        </div>
        <div class="form-group">
          <label class="form-label">Reporta a (Jefe)</label>
          <select id="ag-manager" class="select-input">${managerOptions}</select>
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label">Proveedor preferido</label>
          <select id="ag-provider" class="select-input">
            <option value="auto" ${(!ag || ag.provider === "auto") ? "selected" : ""}>Auto (Groq → Gemini)</option>
            <option value="groq" ${ag?.provider === "groq" ? "selected" : ""}>Groq</option>
            <option value="gemini" ${ag?.provider === "gemini" ? "selected" : ""}>Gemini</option>
            <option value="openrouter" ${ag?.provider === "openrouter" ? "selected" : ""}>OpenRouter</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Presupuesto mensual (USD ref)</label>
          <input id="ag-budget" type="number" step="0.25" min="0.1" class="text-input" value="${ag?.monthlyBudgetUsd ?? 1.0}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Modelo preferido</label>
        <input id="ag-model" class="text-input mono" value="${escapeHtml(ag?.model || "qwen/qwen3.8-27b")}" placeholder="qwen/qwen3.8-27b o gemini-3.5-flash-lite" />
      </div>
      <div class="form-group">
        <label class="form-label">Instrucciones / Skills del agente</label>
        <textarea id="ag-instructions" class="textarea-input" rows="4" placeholder="Qué hace, qué tipo de entregables genera...">${escapeHtml(ag?.instructions || "")}</textarea>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary btn-sm" data-action="close-modal">Cancelar</button>
      <button class="btn btn-primary btn-sm" data-save-agent="${escapeHtml(ag?.id || "")}">💾 Guardar agente</button>
    </div>
  `);
}

function openNewTicketModal() {
  const co = getActiveCompany();
  openModal(`
    <div class="modal-header">
      <h2 class="modal-title">➕ Nuevo Ticket</h2>
      <button class="icon-btn icon-btn-sm" data-action="close-modal">✕</button>
    </div>
    <div class="modal-body">
      <div class="form-group">
        <label class="form-label">Título</label>
        <input id="tkt-title" class="text-input" placeholder="Ej. Crear landing HTML móvil para vender el combo" />
      </div>
      <div class="form-group">
        <label class="form-label">Descripción / Qué debe entregar</label>
        <textarea id="tkt-desc" class="textarea-input" rows="3" placeholder="Detalles concretos..."></textarea>
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label">Asignar a</label>
          <select id="tkt-assignee" class="select-input">
            <option value="">Sin asignar</option>
            ${co.agents.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.avatar + " " + a.name + " (" + a.role + ")")}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Proyecto</label>
          <select id="tkt-project" class="select-input">
            ${(co.projects || []).map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Prioridad</label>
        <select id="tkt-priority" class="select-input">
          <option value="high">Alta</option>
          <option value="medium" selected>Media</option>
          <option value="low">Baja</option>
        </select>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary btn-sm" data-action="close-modal">Cancelar</button>
      <button class="btn btn-primary btn-sm" data-action="create-ticket">Crear ticket</button>
    </div>
  `);
}

function openTicketDetailModal(ticketId, preserveScroll = false) {
  const co = getActiveCompany();
  const t = co.tickets.find((x) => x.id === ticketId);
  if (!t) return;
  activeModalTicketId = ticketId;

  const prj = co.projects.find((p) => p.id === t.projectId);
  const ag = co.agents.find((a) => a.id === t.assigneeId);

  const prevBody = preserveScroll ? document.querySelector("#modal-container .modal-body") : null;
  const scrollTop = prevBody ? prevBody.scrollTop : 0;

  openModal(`
    <div class="modal-header">
      <div style="min-width:0">
        <div class="micro-label" style="margin:0">${escapeHtml(co.name)} → ${escapeHtml(prj?.name || "General")} → ${escapeHtml(t.code)}</div>
        <h2 class="modal-title" style="margin-top:2px">${escapeHtml(t.title)}</h2>
      </div>
      <button class="icon-btn icon-btn-sm" data-action="close-modal">✕</button>
    </div>
    <div class="modal-body">
      ${t.description ? `<p style="margin:0;color:var(--text-dim)">${escapeHtml(t.description)}</p>` : ""}

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label">Estado</label>
          <select class="select-input" data-ticket-status="${escapeHtml(t.id)}">
            ${TICKET_STATUSES.map((s) => `<option value="${s.id}" ${t.status === s.id ? "selected" : ""}>${s.label}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Responsable</label>
          <select class="select-input" data-ticket-assignee="${escapeHtml(t.id)}">
            <option value="">Sin asignar</option>
            ${co.agents.map((a) => `<option value="${escapeHtml(a.id)}" ${t.assigneeId === a.id ? "selected" : ""}>${escapeHtml(a.avatar + " " + a.name)}</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="action-bar">
        ${ag ? `<button class="btn btn-primary btn-xs" data-run-agent-ticket="${escapeHtml(ag.id)}:${escapeHtml(t.id)}">⚡ Correr ${escapeHtml(ag.name)} en este ticket</button>` : ""}
        <button class="btn btn-danger btn-xs" data-delete-ticket="${escapeHtml(t.id)}">🗑️ Borrar ticket</button>
      </div>

      ${(t.deliverables || []).length > 0 ? `
        <div>
          <span class="micro-label">📄 ENTREGABLES (${t.deliverables.length})</span>
          ${t.deliverables.map((d) => `
            <div class="artifact-card">
              <div class="artifact-head">
                <div>
                  <strong>${escapeHtml(d.title)}</strong>
                  <div class="card-sub">${escapeHtml(d.filename)} · por ${escapeHtml(d.createdBy)}</div>
                </div>
                <div class="action-bar">
                  <button class="btn btn-secondary btn-xs" data-copy-artifact="${escapeHtml(t.id)}:${escapeHtml(d.id)}">📋 Copiar</button>
                  <button class="btn btn-primary btn-xs" data-download-artifact="${escapeHtml(t.id)}:${escapeHtml(d.id)}">⬇️ Descargar</button>
                </div>
              </div>
              <div class="artifact-body">${renderMarkdown(d.content)}</div>
            </div>
          `).join("")}
        </div>
      ` : ""}

      <div>
        <span class="micro-label">💬 HILO DE DISCUSIÓN (${(t.comments || []).length})</span>
        <div class="thread-list">
          ${(t.comments || []).length === 0
            ? `<div class="card-sub">Aún no hay comentarios. Escribe abajo para dirigir al agente.</div>`
            : t.comments.map((c) => `
                <div class="thread-bubble ${c.authorType === "owner" ? "owner" : ""}">
                  <div class="thread-head">
                    <span class="thread-author">${escapeHtml(c.authorName)}</span>
                    <span class="thread-time">${fmtTime(c.createdAt)}</span>
                  </div>
                  <div>${renderMarkdown(c.text)}</div>
                </div>
              `).join("")
          }
        </div>

        <div class="form-group" style="margin-top:8px">
          <textarea id="tkt-new-comment" class="textarea-input" rows="2" placeholder="Dale feedback o una orden directa al agente..."></textarea>
          <div class="action-bar">
            <button class="btn btn-secondary btn-xs" data-post-comment="${escapeHtml(t.id)}">💬 Comentar</button>
            ${ag ? `<button class="btn btn-primary btn-xs" data-post-comment-run="${escapeHtml(t.id)}:${escapeHtml(ag.id)}">💬 Comentar y despertar a ${escapeHtml(ag.name)}</button>` : ""}
          </div>
        </div>
      </div>
    </div>
  `);

  if (preserveScroll) {
    const newBody = document.querySelector("#modal-container .modal-body");
    if (newBody) newBody.scrollTop = scrollTop;
  }
}

// Actions Execution
async function triggerCompanyRound() {
  const co = getActiveCompany();
  try {
    setLiveBanner("Iniciando ronda de " + co.name + "...");
    syncChrome();
    const res = await runCompanyRound(co.id, (msg) => setLiveBanner(msg));
    setLiveBanner(null);
    showToast(`⚡ Ronda terminada: ${res.length} agente${res.length === 1 ? "" : "s"} ejecutaron trabajo real.`, "ok");
  } catch (err) {
    setLiveBanner(null);
    showToast(err.message || "Error en la ronda", "err", 4800);
    if (/llaves/i.test(err.message)) openApiModal();
  } finally {
    renderView();
  }
}

async function triggerSingleAgent(agentId, ticketId = null) {
  const co = getActiveCompany();
  const ag = co.agents.find((a) => a.id === agentId);
  if (!ag) return;
  try {
    setLiveBanner(`${ag.avatar} ${ag.name} ejecutando heartbeat...`);
    const r = await runAgentHeartbeat(co.id, agentId, {
      ticketId,
      onProgress: (msg) => setLiveBanner(msg)
    });
    setLiveBanner(null);
    const extras = [];
    if (r.createdTickets.length) extras.push(`+${r.createdTickets.length} tickets`);
    if (r.createdDeliverable) extras.push("📄 entregable");
    if (r.createdApproval) extras.push("✅ pidió aprobación");
    showToast(
      `${ag.name}: listo (${r.telemetry.keyLabel} · ${(r.telemetry.latencyMs / 1000).toFixed(1)}s)${extras.length ? " · " + extras.join(", ") : ""}`,
      "ok",
      4200
    );
  } catch (err) {
    setLiveBanner(null);
    showToast(err.message || "Error en heartbeat", "err", 4800);
    if (/llaves/i.test(err.message)) openApiModal();
  } finally {
    renderView();
  }
}

// Global Event Delegation
function bindEvents() {
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "desktop-company-select" || t.id === "mobile-company-select") {
      setActiveCompany(t.value);
      boardProjectFilter = "all";
      renderView();
      return;
    }
    if (t.dataset.ticketStatus) {
      updateTicket(getActiveCompany().id, t.dataset.ticketStatus, { status: t.value });
      return;
    }
    if (t.dataset.ticketAssignee) {
      updateTicket(getActiveCompany().id, t.dataset.ticketAssignee, { assigneeId: t.value || null });
      return;
    }
    if (t.id === "import-json-file" && t.files?.[0]) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          importStateJson(String(reader.result || ""));
          showToast("📥 Respaldo importado con éxito.", "ok");
          renderView();
        } catch (err) {
          showToast(err.message || "JSON inválido", "err");
        }
      };
      reader.readAsText(t.files[0]);
      t.value = "";
    }
  });

  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-view],[data-action],[data-filter-status],[data-filter-project],[data-filter-audit],[data-open-ticket],[data-run-agent],[data-edit-agent],[data-toggle-pause],[data-fire-agent],[data-save-agent],[data-create-company],[data-switch-company],[data-delete-company],[data-resolve-approval],[data-raise-agent-budget],[data-run-agent-ticket],[data-delete-ticket],[data-copy-artifact],[data-download-artifact],[data-post-comment],[data-post-comment-run]");
    if (!el) return;

    const co = getActiveCompany();

    if (el.dataset.view) {
      currentView = el.dataset.view;
      renderView();
      return;
    }

    if (el.dataset.filterStatus) {
      boardStatusFilter = el.dataset.filterStatus;
      renderView();
      return;
    }
    if (el.dataset.filterProject) {
      boardProjectFilter = el.dataset.filterProject;
      renderView();
      return;
    }
    if (el.dataset.filterAudit) {
      auditFilter = el.dataset.filterAudit;
      renderView();
      return;
    }

    if (el.dataset.openTicket) {
      openTicketDetailModal(el.dataset.openTicket);
      return;
    }

    if (el.dataset.runAgent) {
      await triggerSingleAgent(el.dataset.runAgent);
      return;
    }
    if (el.dataset.editAgent) {
      openAgentModal(el.dataset.editAgent);
      return;
    }
    if (el.dataset.togglePause) {
      toggleAgentPause(co.id, el.dataset.togglePause);
      return;
    }
    if (el.dataset.fireAgent) {
      if (confirm("¿Seguro que quieres despedir a este agente? Sus tickets quedarán sin asignar.")) {
        fireAgent(co.id, el.dataset.fireAgent);
      }
      return;
    }
    if (el.dataset.saveAgent !== undefined) {
      const id = el.dataset.saveAgent;
      const data = {
        name: document.getElementById("ag-name")?.value,
        avatar: document.getElementById("ag-avatar")?.value,
        role: document.getElementById("ag-role")?.value,
        managerId: document.getElementById("ag-manager")?.value,
        provider: document.getElementById("ag-provider")?.value,
        monthlyBudgetUsd: Number(document.getElementById("ag-budget")?.value) || 1.0,
        model: document.getElementById("ag-model")?.value,
        instructions: document.getElementById("ag-instructions")?.value
      };
      if (!data.name?.trim()) {
        showToast("Escribe el nombre del agente.", "warn");
        return;
      }
      if (id) updateAgent(co.id, id, data);
      else addAgent(co.id, data);
      closeModal();
      showToast(id ? "Agente actualizado." : "Agente contratado.", "ok");
      return;
    }

    if (el.dataset.createCompany) {
      const customName = document.getElementById("new-co-name")?.value || "";
      createCompany(el.dataset.createCompany, customName);
      closeModal();
      showToast("🏢 Nueva empresa creada.", "ok");
      return;
    }
    if (el.dataset.switchCompany) {
      setActiveCompany(el.dataset.switchCompany);
      closeModal();
      return;
    }
    if (el.dataset.deleteCompany) {
      if (confirm("¿Eliminar esta empresa y todos sus tickets?")) {
        deleteCompany(el.dataset.deleteCompany);
        openCompanyModal();
      }
      return;
    }

    if (el.dataset.resolveApproval) {
      const apprId = el.dataset.resolveApproval;
      const dec = el.dataset.decision;
      const note = document.getElementById("appr-note-" + apprId)?.value || "";
      const isApproved = dec.startsWith("approved");
      const appr = resolveApproval(co.id, apprId, isApproved ? "approved" : "rejected", note);
      showToast(isApproved ? "✅ Aprobación concedida." : "❌ Solicitud rechazada.", isApproved ? "ok" : "warn");
      if (dec === "approved_run" && appr?.agentId) {
        await triggerSingleAgent(appr.agentId, appr.ticketId || null);
      }
      return;
    }

    if (el.dataset.raiseAgentBudget) {
      const ag = co.agents.find((a) => a.id === el.dataset.raiseAgentBudget);
      if (ag) {
        const nextBudget = Number((Number(ag.monthlyBudgetUsd) + 1).toFixed(2));
        updateAgent(co.id, ag.id, {
          monthlyBudgetUsd: nextBudget,
          status: ag.status === "budget_paused" ? "active" : ag.status
        });
        showToast(`Presupuesto de ${ag.name} subido a ${fmtUsd(nextBudget)}.`, "ok");
      }
      return;
    }

    if (el.dataset.runAgentTicket) {
      const [agentId, ticketId] = el.dataset.runAgentTicket.split(":");
      await triggerSingleAgent(agentId, ticketId);
      return;
    }

    if (el.dataset.deleteTicket) {
      if (confirm("¿Borrar este ticket?")) {
        deleteTicket(co.id, el.dataset.deleteTicket);
        closeModal();
      }
      return;
    }

    if (el.dataset.copyArtifact || el.dataset.downloadArtifact) {
      const raw = el.dataset.copyArtifact || el.dataset.downloadArtifact;
      const [tId, dId] = raw.split(":");
      const tkt = co.tickets.find((x) => x.id === tId);
      const art = tkt?.deliverables?.find((d) => d.id === dId);
      if (!art) return;
      if (el.dataset.copyArtifact) {
        await navigator.clipboard.writeText(art.content);
        showToast("📋 Entregable copiado al portapapeles.", "ok");
      } else {
        const blob = new Blob([art.content], {
          type: art.format === "html" ? "text/html;charset=utf-8" : "text/markdown;charset=utf-8"
        });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = art.filename;
        a.click();
        URL.revokeObjectURL(a.href);
        showToast("⬇️ Descargando " + art.filename, "ok");
      }
      return;
    }

    if (el.dataset.postComment || el.dataset.postCommentRun) {
      const txtEl = document.getElementById("tkt-new-comment");
      const text = txtEl?.value?.trim();
      if (!text) {
        showToast("Escribe un comentario primero.", "warn");
        return;
      }
      if (el.dataset.postComment) {
        addTicketComment(co.id, el.dataset.postComment, {
          authorType: "owner",
          authorName: "👑 Tú (Dueño)",
          text
        });
        openTicketDetailModal(el.dataset.postComment, true);
      } else {
        const [tId, agId] = el.dataset.postCommentRun.split(":");
        addTicketComment(co.id, tId, {
          authorType: "owner",
          authorName: "👑 Tú (Dueño)",
          text
        });
        openTicketDetailModal(tId, true);
        await triggerSingleAgent(agId, tId);
      }
      return;
    }

    // Named actions
    switch (el.dataset.action) {
      case "install-pwa":
        await handleInstallPwa();
        break;
      case "close-modal":
        closeModal();
        break;
      case "open-api-modal":
        openApiModal();
        break;
      case "save-api-keys": {
        const saved = saveApiKeys({
          groqText: document.getElementById("api-groq-keys")?.value || "",
          geminiText: document.getElementById("api-gemini-keys")?.value || "",
          openRouterKey: document.getElementById("api-openrouter-key")?.value || ""
        });
        closeModal();
        syncChrome();
        renderView();
        showToast(
          `💾 Guardadas: ${saved.groqKeys.length} Groq, ${saved.geminiKeys.length} Gemini${saved.openRouterKey ? ", 1 OpenRouter" : ""}.`,
          "ok"
        );
        break;
      }
      case "test-api-keys": {
        saveApiKeys({
          groqText: document.getElementById("api-groq-keys")?.value || "",
          geminiText: document.getElementById("api-gemini-keys")?.value || "",
          openRouterKey: document.getElementById("api-openrouter-key")?.value || ""
        });
        const box = document.getElementById("api-test-results");
        const btn = document.getElementById("btn-test-keys");
        if (btn) { btn.disabled = true; btn.textContent = "⏳ Probando..."; }
        if (box) box.innerHTML = '<div class="card-sub">Probando cada llave en vivo...</div>';
        const results = await testAllKeys();
        if (btn) { btn.disabled = false; btn.textContent = "🧪 Probar llaves"; }
        if (box) {
          box.innerHTML = results.length === 0
            ? '<div class="card-sub">No pegaste ninguna llave todavía.</div>'
            : results.map((r) => `
                <div class="feed-item">
                  <div class="feed-top">
                    <strong>${escapeHtml(r.label)}</strong>
                    <span class="badge ${r.ok ? "badge-ok" : "badge-red"}">${r.ok ? `✅ OK · ${r.latencyMs}ms` : "❌ Falló"}</span>
                  </div>
                  <div class="card-sub">${r.ok ? escapeHtml(r.model) : escapeHtml(r.error)}</div>
                </div>
              `).join("");
        }
        syncChrome();
        break;
      }
      case "open-company-modal":
        openCompanyModal();
        break;
      case "edit-company-goal": {
        const nextGoal = prompt("Meta principal de " + co.name + ":", co.goal);
        if (nextGoal && nextGoal.trim()) {
          updateCompany(co.id, { goal: nextGoal.trim() });
          showToast("Meta actualizada.", "ok");
        }
        break;
      }
      case "open-new-agent":
        openAgentModal(null);
        break;
      case "open-new-project": {
        const name = prompt("Nombre del nuevo proyecto:");
        if (name && name.trim()) {
          addProject(co.id, name.trim());
          showToast("Proyecto creado.", "ok");
        }
        break;
      }
      case "open-new-ticket":
        openNewTicketModal();
        break;
      case "create-ticket": {
        const title = document.getElementById("tkt-title")?.value?.trim();
        if (!title) {
          showToast("Escribe el título del ticket.", "warn");
          return;
        }
        addTicket(co.id, {
          title,
          description: document.getElementById("tkt-desc")?.value || "",
          assigneeId: document.getElementById("tkt-assignee")?.value || null,
          projectId: document.getElementById("tkt-project")?.value || null,
          priority: document.getElementById("tkt-priority")?.value || "medium",
          status: "todo"
        });
        closeModal();
        showToast("Ticket creado.", "ok");
        break;
      }
      case "run-round":
        await triggerCompanyRound();
        break;
      case "toggle-autopilot":
        startAutopilot(
          co.id,
          60,
          (msg) => setLiveBanner("⏱️ Auto-piloto · " + msg),
          (err) => {
            setLiveBanner(null);
            if (err) showToast("Auto-piloto detenido: " + err.message, "err", 4500);
            renderView();
          }
        );
        showToast("⏱️ Auto-piloto activado (cada 60s).", "ok");
        renderView();
        break;
      case "stop-run":
        stopRunning();
        setLiveBanner(null);
        showToast("⏹ Ejecución y auto-piloto detenidos.", "warn");
        renderView();
        break;
      case "raise-company-budget": {
        const nextCap = Number((Number(co.monthlyBudgetUsd) + 2).toFixed(2));
        updateCompany(co.id, { monthlyBudgetUsd: nextCap });
        showToast("Presupuesto de la empresa subido a " + fmtUsd(nextCap), "ok");
        break;
      }
      case "reset-month-budget":
        if (confirm("¿Reiniciar el contador mensual de gastos a $0.00 y reactivar agentes pausados por presupuesto?")) {
          resetCompanyMonthBudget(co.id);
          showToast("🔄 Contador mensual reiniciado.", "ok");
        }
        break;
      case "export-json": {
        const blob = new Blob([exportStateJson()], { type: "application/json;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "empresa-ia-respaldo.json";
        a.click();
        URL.revokeObjectURL(a.href);
        showToast("📤 Respaldo descargado (sin llaves API).", "ok");
        break;
      }
      case "import-json":
        document.getElementById("import-json-file")?.click();
        break;
      case "copy-app-url": {
        const url = window.location.href.split("#")[0];
        await navigator.clipboard.writeText(url);
        showToast("📋 URL copiada. Pégala en Cielo → ⋮ → 🏢 Paperclip → 🔗 URL.", "ok", 4000);
        break;
      }
    }
  });
}

// Boot
subscribe(() => renderView());
bindEvents();
initPwa();
renderView();
