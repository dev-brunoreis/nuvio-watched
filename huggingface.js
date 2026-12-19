import { parseJsonObject } from "./llm-json.js";
import { sleep } from "./gemini.js";

const HF_FALLBACK_MODELS = [
  "Qwen/Qwen2.5-7B-Instruct",
  "microsoft/Phi-3-mini-4k-instruct",
  "HuggingFaceH4/zephyr-7b-beta",
];

function primaryHfModelId() {
  const fromCfg = globalThis.__NUVIO_CONFIG__?.hfModel;
  const fromState = globalThis.__nuvioHfModel;
  const m = (fromCfg || fromState || "Qwen/Qwen2.5-7B-Instruct").trim();
  return m || "Qwen/Qwen2.5-7B-Instruct";
}

function hfModelCandidates() {
  const primary = primaryHfModelId();
  const seen = new Set();
  const out = [];
  for (const id of [primary, ...HF_FALLBACK_MODELS]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function hfChatUrl() {
  return `${location.origin}/api/hf/v1/chat/completions`;
}

function hfDirectChatUrl() {
  return "https://router.huggingface.co/v1/chat/completions";
}

const HF_TIMEOUT_MS = 28_000;
const HF_MAX_RETRIES = 2;
const HF_RETRY_MS = [1500, 4000];

function isRetryableStatus(status) {
  return status === 503 || status === 429 || status === 502 || status === 500 || status === 408;
}

async function postHf(url, apiKey, body, signal) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const err = new Error(`HF ${res.status}${errText ? `: ${errText.slice(0, 200)}` : ""}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function postWithProxyFallback(apiKey, body, signal) {
  try {
    return await postHf(hfChatUrl(), apiKey, body, signal);
  } catch (proxyErr) {
    if (signal?.aborted) throw proxyErr;
    try {
      return await postHf(hfDirectChatUrl(), apiKey, body, signal);
    } catch (directErr) {
      const msg = String(proxyErr.message || directErr.message || "");
      if (msg.includes("Failed to fetch")) {
        const cors = new Error(
          "Hugging Face bloqueado pelo navegador (CORS). Use o deploy Docker (proxy /api/hf) ou salve só a chave Gemini.",
        );
        cors.status = 0;
        throw cors;
      }
      throw directErr.status ? directErr : proxyErr;
    }
  }
}

export async function hfGenerateJson(apiKey, userPrompt, systemPrompt, onRetry) {
  if (!apiKey) {
    throw new Error("Salve o token Hugging Face em Ajustes (grátis em huggingface.co/settings/tokens).");
  }

  const models = hfModelCandidates();
  let lastErr = null;

  for (let mi = 0; mi < models.length; mi += 1) {
    const modelId = models[mi];
    for (let attempt = 0; attempt < HF_MAX_RETRIES; attempt += 1) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), HF_TIMEOUT_MS);
      const body = {
        model: modelId,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.75,
        max_tokens: 8192,
      };

      try {
        onRetry?.({
          provider: "hf",
          modelId,
          message: `Hugging Face · ${modelId.split("/").pop()}…`,
        });
        const data = await postWithProxyFallback(apiKey, body, ac.signal);
        const text = data.choices?.[0]?.message?.content || "";
        return parseJsonObject(text);
      } catch (err) {
        lastErr = err;
        const status = err.status || (err.name === "AbortError" ? 408 : 0);
        if (status === 401 || status === 403) {
          throw new Error("Token Hugging Face inválido. Crie um em huggingface.co/settings/tokens.");
        }

        const retryable = status === 408 || isRetryableStatus(status) || err.name === "AbortError";
        const canRetry = retryable && attempt < HF_MAX_RETRIES - 1;
        const canSwitch = retryable && mi < models.length - 1;

        if (canRetry) {
          const wait = HF_RETRY_MS[attempt] || 4000;
          onRetry?.({
            provider: "hf",
            modelId,
            message: `HF ocupado — nova tentativa em ${Math.round(wait / 1000)}s…`,
          });
          await sleep(wait);
          continue;
        }
        if (canSwitch) {
          onRetry?.({
            provider: "hf",
            message: `Trocando modelo HF → ${models[mi + 1].split("/").pop()}…`,
          });
          break;
        }
        if (mi === models.length - 1) throw err;
        break;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  throw lastErr || new Error("Falha ao consultar Hugging Face.");
}