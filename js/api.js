// Free Multi-Provider API Engine (Groq + Gemini + OpenRouter) — 100% BYOK in localStorage, ZERO hardcoded keys

const KEYS_STORAGE = "empresa_ia_keys_v1";

export const GROQ_DEFAULT_MODELS = [
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-20b"
];

export const GEMINI_DEFAULT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-2.5-flash-lite"
];

export const OPENROUTER_DEFAULT_MODEL = "meta-llama/llama-3.3-70b-instruct:free";

// Round-robin pointers & 60s cooldown registry
let groqCursor = 0;
let geminiCursor = 0;
const keyCooldownUntil = new Map();

export function loadApiKeys() {
  try {
    const raw = localStorage.getItem(KEYS_STORAGE);
    if (!raw) return { groqKeys: [], geminiKeys: [], openRouterKey: "" };
    const p = JSON.parse(raw);
    return {
      groqKeys: Array.isArray(p.groqKeys) ? p.groqKeys.filter(Boolean) : [],
      geminiKeys: Array.isArray(p.geminiKeys) ? p.geminiKeys.filter(Boolean) : [],
      openRouterKey: typeof p.openRouterKey === "string" ? p.openRouterKey.trim() : ""
    };
  } catch {
    return { groqKeys: [], geminiKeys: [], openRouterKey: "" };
  }
}

export function saveApiKeys({ groqText = "", geminiText = "", openRouterKey = "" }) {
  const parseLines = (txt) =>
    String(txt || "")
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 8);
  const data = {
    groqKeys: [...new Set(parseLines(groqText))],
    geminiKeys: [...new Set(parseLines(geminiText))],
    openRouterKey: String(openRouterKey || "").trim()
  };
  localStorage.setItem(KEYS_STORAGE, JSON.stringify(data));
  return data;
}

export function countConfiguredKeys() {
  const k = loadApiKeys();
  return {
    groq: k.groqKeys.length,
    gemini: k.geminiKeys.length,
    openrouter: k.openRouterKey ? 1 : 0,
    total: k.groqKeys.length + k.geminiKeys.length + (k.openRouterKey ? 1 : 0)
  };
}

// Reference cost USD (free tier = $0 real spend, reference rates used for Paperclip budget governance)
function estimateReferenceCost(provider, promptTokens, completionTokens) {
  const inRate = provider === "gemini" ? 0.10 : 0.15;   // per 1M input tokens
  const outRate = provider === "gemini" ? 0.40 : 0.60;  // per 1M output tokens
  return (promptTokens * inRate + completionTokens * outRate) / 1_000_000;
}

function isCoolingDown(keyId) {
  const until = keyCooldownUntil.get(keyId) || 0;
  return Date.now() < until;
}

function setCooldown(keyId, ms = 60_000) {
  keyCooldownUntil.set(keyId, Date.now() + ms);
}

async function fetchWithTimeout(url, options, timeoutMs = 22_000, externalSignal = null) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error("Timeout de API")), timeoutMs);
  const onAbort = () => ctrl.abort(new Error("Cancelado por el usuario"));
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      throw new Error("Cancelado por el usuario");
    }
    externalSignal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener("abort", onAbort);
  }
}

async function callGroq(key, keyLabel, model, systemPrompt, userPrompt, maxTokens, signal) {
  const t0 = performance.now();
  const res = await fetchWithTimeout(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        temperature: 0.55,
        max_tokens: maxTokens
      })
    },
    22_000,
    signal
  );

  const latencyMs = Math.round(performance.now() - t0);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || "Groq HTTP " + res.status);
    err.status = res.status;
    throw err;
  }

  const text = data?.choices?.[0]?.message?.content || "";
  const promptTokens = data?.usage?.prompt_tokens || Math.ceil((systemPrompt.length + userPrompt.length) / 4);
  const completionTokens = data?.usage?.completion_tokens || Math.ceil(text.length / 4);

  return {
    text,
    provider: "groq",
    keyLabel,
    model,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    costUsd: estimateReferenceCost("groq", promptTokens, completionTokens),
    latencyMs
  };
}

async function callGemini(key, keyLabel, model, systemPrompt, userPrompt, maxTokens, signal) {
  const t0 = performance.now();
  const cleanModel = model.replace(/^models\//, "");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.55,
          maxOutputTokens: maxTokens
        }
      })
    },
    24_000,
    signal
  );

  const latencyMs = Math.round(performance.now() - t0);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || "Gemini HTTP " + res.status);
    err.status = res.status;
    throw err;
  }

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || "").join("");
  const promptTokens = data?.usageMetadata?.promptTokenCount || Math.ceil((systemPrompt.length + userPrompt.length) / 4);
  const completionTokens = data?.usageMetadata?.candidatesTokenCount || Math.ceil(text.length / 4);

  return {
    text,
    provider: "gemini",
    keyLabel,
    model: cleanModel,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    costUsd: estimateReferenceCost("gemini", promptTokens, completionTokens),
    latencyMs
  };
}

async function callOpenRouter(key, model, systemPrompt, userPrompt, maxTokens, signal) {
  const t0 = performance.now();
  const res = await fetchWithTimeout(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
        "HTTP-Referer": window.location.origin,
        "X-Title": "Empresa IA"
      },
      body: JSON.stringify({
        model: model || OPENROUTER_DEFAULT_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        temperature: 0.55,
        max_tokens: maxTokens
      })
    },
    25_000,
    signal
  );

  const latencyMs = Math.round(performance.now() - t0);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || "OpenRouter HTTP " + res.status);
    err.status = res.status;
    throw err;
  }

  const text = data?.choices?.[0]?.message?.content || "";
  const promptTokens = data?.usage?.prompt_tokens || Math.ceil((systemPrompt.length + userPrompt.length) / 4);
  const completionTokens = data?.usage?.completion_tokens || Math.ceil(text.length / 4);

  return {
    text,
    provider: "openrouter",
    keyLabel: "OpenRouter",
    model: model || OPENROUTER_DEFAULT_MODEL,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    costUsd: estimateReferenceCost("openrouter", promptTokens, completionTokens),
    latencyMs
  };
}

function buildProviderOrder(preferred) {
  if (preferred === "gemini") return ["gemini", "groq", "openrouter"];
  if (preferred === "openrouter") return ["openrouter", "groq", "gemini"];
  return ["groq", "gemini", "openrouter"];
}

export async function generateCompletion({
  systemPrompt,
  userPrompt,
  preferredProvider = "auto",
  preferredModel = "",
  maxTokens = 1600,
  signal = null
}) {
  const keys = loadApiKeys();
  if (keys.groqKeys.length === 0 && keys.geminiKeys.length === 0 && !keys.openRouterKey) {
    throw new Error("No tienes llaves configuradas. Toca ⚙️ APIs y pega tus llaves gratis de Groq o Gemini.");
  }

  const order = buildProviderOrder(preferredProvider);
  const errors = [];

  for (const prov of order) {
    if (signal?.aborted) throw new Error("Cancelado por el usuario");

    if (prov === "groq" && keys.groqKeys.length > 0) {
      const modelsToTry = preferredModel && !preferredModel.startsWith("gemini")
        ? [preferredModel, ...GROQ_DEFAULT_MODELS.filter((m) => m !== preferredModel)]
        : GROQ_DEFAULT_MODELS;

      const totalKeys = keys.groqKeys.length;
      const startIdx = groqCursor % totalKeys;
      groqCursor = (groqCursor + 1) % totalKeys;

      for (let offset = 0; offset < totalKeys; offset++) {
        const idx = (startIdx + offset) % totalKeys;
        const key = keys.groqKeys[idx];
        const keyId = "groq_" + idx;
        const keyLabel = `Groq #${idx + 1}`;

        // Skip cooling-down key unless it's the last resort
        if (isCoolingDown(keyId) && offset < totalKeys - 1) continue;

        for (const model of modelsToTry) {
          try {
            return await callGroq(key, keyLabel, model, systemPrompt, userPrompt, maxTokens, signal);
          } catch (err) {
            if (signal?.aborted) throw err;
            const st = err.status || 0;
            errors.push(`${keyLabel} (${model}): ${err.message}`);
            // If 404/400 model not found, try next model on same key; otherwise cooldown this key & rotate!
            if (st === 404 || (st === 400 && /model/i.test(err.message))) {
              continue;
            }
            if (st === 429 || st >= 500 || /timeout/i.test(err.message)) {
              setCooldown(keyId, 60_000);
            }
            break;
          }
        }
      }
    }

    if (prov === "gemini" && keys.geminiKeys.length > 0) {
      const modelsToTry = preferredModel && preferredModel.startsWith("gemini")
        ? [preferredModel, ...GEMINI_DEFAULT_MODELS.filter((m) => m !== preferredModel)]
        : GEMINI_DEFAULT_MODELS;

      const totalKeys = keys.geminiKeys.length;
      const startIdx = geminiCursor % totalKeys;
      geminiCursor = (geminiCursor + 1) % totalKeys;

      for (let offset = 0; offset < totalKeys; offset++) {
        const idx = (startIdx + offset) % totalKeys;
        const key = keys.geminiKeys[idx];
        const keyId = "gemini_" + idx;
        const keyLabel = `Gemini #${idx + 1}`;

        if (isCoolingDown(keyId) && offset < totalKeys - 1) continue;

        for (const model of modelsToTry) {
          try {
            return await callGemini(key, keyLabel, model, systemPrompt, userPrompt, maxTokens, signal);
          } catch (err) {
            if (signal?.aborted) throw err;
            const st = err.status || 0;
            errors.push(`${keyLabel} (${model}): ${err.message}`);
            if (st === 404 || (st === 400 && /model/i.test(err.message))) {
              continue;
            }
            if (st === 429 || st >= 500 || /timeout/i.test(err.message)) {
              setCooldown(keyId, 60_000);
            }
            break;
          }
        }
      }
    }

    if (prov === "openrouter" && keys.openRouterKey) {
      try {
        const model = preferredModel.includes("/") && preferredProvider === "openrouter"
          ? preferredModel
          : OPENROUTER_DEFAULT_MODEL;
        return await callOpenRouter(keys.openRouterKey, model, systemPrompt, userPrompt, maxTokens, signal);
      } catch (err) {
        if (signal?.aborted) throw err;
        errors.push(`OpenRouter: ${err.message}`);
      }
    }
  }

  throw new Error("Todas las APIs fallaron: " + errors.slice(0, 3).join(" | "));
}

// Live key tester from browser
export async function testAllKeys() {
  const keys = loadApiKeys();
  const results = [];

  for (let i = 0; i < keys.groqKeys.length; i++) {
    const label = `Groq #${i + 1}`;
    let passed = false;
    let lastErr = "";
    for (const model of GROQ_DEFAULT_MODELS.slice(0, 3)) {
      try {
        const r = await callGroq(keys.groqKeys[i], label, model, "Responde solo OK.", "Di OK", 12, null);
        results.push({ provider: "groq", label, ok: true, model: r.model, latencyMs: r.latencyMs });
        passed = true;
        break;
      } catch (e) {
        lastErr = e.message;
        if (e.status !== 404 && !(e.status === 400 && /model/i.test(e.message))) break;
      }
    }
    if (!passed) results.push({ provider: "groq", label, ok: false, error: lastErr });
  }

  for (let i = 0; i < keys.geminiKeys.length; i++) {
    const label = `Gemini #${i + 1}`;
    let passed = false;
    let lastErr = "";
    for (const model of GEMINI_DEFAULT_MODELS.slice(0, 2)) {
      try {
        const r = await callGemini(keys.geminiKeys[i], label, model, "Responde solo OK.", "Di OK", 12, null);
        results.push({ provider: "gemini", label, ok: true, model: r.model, latencyMs: r.latencyMs });
        passed = true;
        break;
      } catch (e) {
        lastErr = e.message;
        if (e.status !== 404) break;
      }
    }
    if (!passed) results.push({ provider: "gemini", label, ok: false, error: lastErr });
  }

  if (keys.openRouterKey) {
    try {
      const r = await callOpenRouter(keys.openRouterKey, OPENROUTER_DEFAULT_MODEL, "Responde solo OK.", "Di OK", 12, null);
      results.push({ provider: "openrouter", label: "OpenRouter", ok: true, model: r.model, latencyMs: r.latencyMs });
    } catch (e) {
      results.push({ provider: "openrouter", label: "OpenRouter", ok: false, error: e.message });
    }
  }

  return results;
}
