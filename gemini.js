import { parseJsonObject } from "./llm-json.js";

/** Modelos em ordem de preferência; o primeiro disponível na config vem antes. */
const GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-2.5-flash-lite",
];

function primaryModelId() {
  const fromCfg = globalThis.__NUVIO_CONFIG__?.geminiModel;
  const fromState = globalThis.__nuvioGeminiModel;
  const m = (fromCfg || fromState || "gemini-3.8-flash").trim();
  return m || "gemini-3.8-flash";
}

const GEMINI_FAST_MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash"];

function modelCandidates(fastFirst = false) {
  const primary = primaryModelId();
  const seen = new Set();
  const out = [];
  const tail = [primary, ...GEMINI_FALLBACK_MODELS];
  const order = fastFirst ? [...GEMINI_FAST_MODELS, ...tail] : tail;
  for (const id of order) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function geminiEndpoint(apiKey, modelId) {
  const key = encodeURIComponent(apiKey);
  const path = `/v1beta/models/${modelId}:generateContent?key=${key}`;
  return `${location.origin}/api/gemini${path}`;
}

function geminiDirectEndpoint(apiKey, modelId) {
  const key = encodeURIComponent(apiKey);
  return `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${key}`;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status) {
  return status === 503 || status === 429 || status === 502 || status === 500;
}

function highDemandMessage(lastStatus) {
  if (lastStatus === 429) {
    return "Muitas requisições ao Gemini agora. Aguarde alguns segundos e toque em Sugerir de novo.";
  }
  if (lastStatus === 503 || lastStatus === 502) {
    return "Gemini com alta demanda (servidor ocupado). Aguarde ~10–30 s e tente novamente — tentamos vários modelos automaticamente.";
  }
  return "Não foi possível falar com o Gemini agora. Espere um pouco e tente de novo.";
}

async function postGemini(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const err = new Error(`Gemini ${res.status}${errText ? `: ${errText.slice(0, 200)}` : ""}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function postWithProxyFallback(apiKey, modelId, body) {
  try {
    return await postGemini(geminiEndpoint(apiKey, modelId), body);
  } catch (proxyErr) {
    try {
      return await postGemini(geminiDirectEndpoint(apiKey, modelId), body);
    } catch (directErr) {
      const msg = String(proxyErr.message || directErr.message || "");
      if (msg.includes("Failed to fetch")) {
        const cors = new Error(
          "Gemini bloqueado pelo navegador (CORS). Rode com Docker/nginx (proxy /api/gemini) ou abra pela URL do deploy.",
        );
        cors.status = 0;
        throw cors;
      }
      const pick = directErr.status ? directErr : proxyErr;
      throw pick;
    }
  }
}

const MAX_RETRIES_PER_MODEL = 3;
const RETRY_DELAYS_MS = [2000, 5000, 10000];

export async function geminiGenerateJson(apiKey, userPrompt, systemPrompt, onRetry, options = {}) {
  if (!apiKey) {
    throw new Error("Salve a chave da API Gemini em Ajustes.");
  }

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: "user", parts: [{ text: userPrompt }] }],
    generationConfig: {
      temperature: 0.85,
      responseMimeType: "application/json",
    },
  };

  const models = modelCandidates(!!options.fastFirst);
  let lastStatus = 0;
  let lastErr = null;

  for (let mi = 0; mi < models.length; mi += 1) {
    const modelId = models[mi];
    for (let attempt = 0; attempt < MAX_RETRIES_PER_MODEL; attempt += 1) {
      try {
        const data = await postWithProxyFallback(apiKey, modelId, body);
        const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
        if (!text) throw new Error("Gemini não devolveu sugestões. Tente de novo.");
        return parseJsonObject(text);
      } catch (err) {
        lastErr = err;
        const status = err.status || 0;
        if (status) lastStatus = status;

        if (status === 401 || status === 403) {
          throw new Error("Chave Gemini inválida ou sem permissão. Confira em Ajustes.");
        }
        if (status === 400) {
          throw new Error(`Pedido rejeitado pelo Gemini${err.message ? ` (${String(err.message).slice(0, 120)})` : "."}`);
        }

        const retryable = !status || isRetryableStatus(status);
        const canRetry = retryable && attempt < MAX_RETRIES_PER_MODEL - 1;
        const canSwitchModel = retryable && mi < models.length - 1;

        if (canRetry) {
          const wait = RETRY_DELAYS_MS[attempt] || 10000;
          onRetry?.({
            modelId,
            attempt: attempt + 1,
            maxAttempts: MAX_RETRIES_PER_MODEL,
            status,
            waitMs: wait,
            message: `Alta demanda no Gemini (${status || "rede"}). Tentando de novo em ${Math.round(wait / 1000)}s…`,
          });
          await sleep(wait);
          continue;
        }

        if (canSwitchModel) {
          onRetry?.({
            modelId,
            attempt: MAX_RETRIES_PER_MODEL,
            status,
            waitMs: 0,
            message: `Modelo ${modelId} indisponível — trocando para ${models[mi + 1]}…`,
            switchingModel: true,
          });
          break;
        }

        if (isRetryableStatus(status) || !status) {
          throw new Error(highDemandMessage(lastStatus));
        }
        throw err;
      }
    }
  }

  if (isRetryableStatus(lastStatus) || !lastStatus) {
    throw new Error(highDemandMessage(lastStatus));
  }
  throw lastErr || new Error("Falha ao consultar o Gemini.");
}