/** Extrai objeto JSON de resposta de modelo (markdown, texto extra, etc.). */
export function parseJsonObject(text) {
  const raw = String(text || "").trim();
  if (!raw) throw new Error("Resposta vazia do modelo.");
  try {
    return JSON.parse(raw);
  } catch {
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error("Resposta em formato inválido (esperado JSON).");
  }
}