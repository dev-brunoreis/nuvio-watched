/** Padrão atual na AI Studio; override com GEMINI_MODEL no Coolify. */
function geminiModelId() {
  const fromCfg = globalThis.__NUVIO_CONFIG__?.geminiModel;
  const m = (fromCfg || "gemini-3.8-flash").trim();
  return m || "gemini-3.8-flash";
}

function geminiEndpoint(apiKey) {
  const key = encodeURIComponent(apiKey);
  const path = `/v1beta/models/${geminiModelId()}:generateContent?key=${key}`;
  return `${location.origin}/api/gemini${path}`;
}

function geminiDirectEndpoint(apiKey) {
  const key = encodeURIComponent(apiKey);
  return `https://generativelanguage.googleapis.com/v1beta/models/${geminiModelId()}:generateContent?key=${key}`;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function geminiGenerateJson(apiKey, userPrompt, systemPrompt) {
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

  const post = async (url) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini ${res.status}${errText ? `: ${errText.slice(0, 200)}` : ""}`);
    }
    return res.json();
  };

  let data;
  try {
    data = await post(geminiEndpoint(apiKey));
  } catch (proxyErr) {
  try {
      data = await post(geminiDirectEndpoint(apiKey));
    } catch (directErr) {
      const msg = String(proxyErr.message || directErr.message || "");
      if (msg.includes("Failed to fetch")) {
        throw new Error(
          "Gemini bloqueado pelo navegador (CORS). Rode com Docker/nginx (proxy /api/gemini) ou abra pela URL do deploy.",
        );
      }
      throw directErr;
    }
  }

  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
  if (!text) throw new Error("Gemini não devolveu sugestões. Tente de novo.");
  try {
    return JSON.parse(text);
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error("Resposta do Gemini em formato inválido.");
  }
}