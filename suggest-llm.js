import { geminiGenerateJson } from "./gemini.js";
import { hfGenerateJson } from "./huggingface.js";

/**
 * @param {'auto'|'gemini'|'huggingface'} provider
 * @param {{ geminiKey?: string, hfKey?: string }} keys
 */
export async function generateSuggestionsJson(provider, keys, userPrompt, systemPrompt, onRetry) {
  const mode = provider || "auto";
  const geminiKey = keys.geminiKey?.trim() || "";
  const hfKey = keys.hfKey?.trim() || "";

  if (mode === "gemini" && !geminiKey) {
    throw new Error("Salve a chave Gemini em Ajustes ou escolha outro motor.");
  }
  if (mode === "huggingface" && !hfKey) {
    throw new Error("Salve o token Hugging Face em Ajustes ou escolha Gemini.");
  }
  if (mode === "auto" && !geminiKey && !hfKey) {
    throw new Error("Salve chave Gemini e/ou token Hugging Face em Ajustes.");
  }

  const tryHf = hfKey && (mode === "huggingface" || mode === "auto");
  const tryGemini = geminiKey && (mode === "gemini" || mode === "auto");

  if (tryHf) {
    try {
      return await hfGenerateJson(hfKey, userPrompt, systemPrompt, onRetry);
    } catch (hfErr) {
      if (mode === "huggingface" || !tryGemini) throw hfErr;
      onRetry?.({
        provider: "gemini",
        message: "HF demorou ou falhou — caindo para Gemini (modo rápido)…",
      });
    }
  }

  return geminiGenerateJson(geminiKey, userPrompt, systemPrompt, onRetry, { fastFirst: mode === "auto" });
}