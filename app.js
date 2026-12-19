import { generateSuggestionsJson } from "./suggest-llm.js";

const SUGGEST_COUNT_CHOICES = [14, 20, 28, 36];
const SUGGEST_PROVIDER_CHOICES = ["auto", "huggingface", "gemini"];

function loadTasteOpts() {
  const defaults = {
    preferRecent: true,
    avoidBlockbuster: true,
    onlySeries: false,
    onlyMovies: false,
    suggestCount: 20,
    suggestProvider: "auto",
  };
  try {
    const raw = JSON.parse(localStorage.getItem("nuvio_taste_opts") || "{}");
    const n = Number(raw.suggestCount);
    const provider = String(raw.suggestProvider || "auto");
    return {
      preferRecent: raw.preferRecent !== false,
      avoidBlockbuster: raw.avoidBlockbuster !== false,
      onlySeries: !!raw.onlySeries,
      onlyMovies: !!raw.onlyMovies,
      suggestCount: SUGGEST_COUNT_CHOICES.includes(n) ? n : defaults.suggestCount,
      suggestProvider: SUGGEST_PROVIDER_CHOICES.includes(provider) ? provider : "auto",
    };
  } catch {
    return defaults;
  }
}

export function saveTasteOpts() {
  localStorage.setItem("nuvio_taste_opts", JSON.stringify(state.tasteOpts));
}

export { SUGGEST_COUNT_CHOICES, SUGGEST_PROVIDER_CHOICES };

const TMDB = "https://api.themoviedb.org/3";
const IMG_W342 = "https://image.tmdb.org/t/p/w342";
const IMG_W500 = "https://image.tmdb.org/t/p/w500";
const IMG_W780 = "https://image.tmdb.org/t/p/w780";
const IMG_PROFILE = "https://image.tmdb.org/t/p/w185";
const LANG = "pt-BR";
const PAGE_SIZE = 16;

const GENRE_NAMES = {
  18: "Drama", 35: "Comédia", 10749: "Romance", 10751: "Família",
  9648: "Mistério", 80: "Crime", 99: "Documentário", 16: "Animação",
  28: "Ação", 12: "Aventura", 878: "Ficção científica", 27: "Terror",
  53: "Suspense", 10765: "Sci-Fi & Fantasy", 10759: "Action & Adventure",
};

const TV_STATUS = {
  "Returning Series": "Em exibição",
  Ended: "Encerrada",
  Canceled: "Cancelada",
};

export const MOVIE_GENRES = [
  { id: 28, name: "Ação" }, { id: 12, name: "Aventura" }, { id: 16, name: "Animação" },
  { id: 35, name: "Comédia" }, { id: 80, name: "Crime" }, { id: 99, name: "Documentário" },
  { id: 18, name: "Drama" }, { id: 10751, name: "Família" }, { id: 14, name: "Fantasia" },
  { id: 36, name: "História" }, { id: 27, name: "Terror" }, { id: 10402, name: "Música" },
  { id: 9648, name: "Mistério" }, { id: 10749, name: "Romance" }, { id: 878, name: "Ficção científica" },
  { id: 53, name: "Suspense" }, { id: 10752, name: "Guerra" }, { id: 37, name: "Faroeste" },
];

export const TV_GENRES = [
  { id: 10759, name: "Ação e aventura" }, { id: 16, name: "Animação" }, { id: 35, name: "Comédia" },
  { id: 80, name: "Crime" }, { id: 99, name: "Documentário" }, { id: 18, name: "Drama" },
  { id: 10751, name: "Família" }, { id: 10762, name: "Infantil" }, { id: 9648, name: "Mistério" },
  { id: 10763, name: "Notícias" }, { id: 10764, name: "Reality" }, { id: 10765, name: "Sci-Fi e Fantasy" },
  { id: 10766, name: "Novela" }, { id: 10767, name: "Talk show" }, { id: 10768, name: "Guerra e política" },
  { id: 37, name: "Faroeste" },
];

function loadSelectedMeta() {
  const meta = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem("nuvio_selected_meta") || "{}");
    if (raw && typeof raw === "object") {
      for (const [k, v] of Object.entries(raw)) {
        if (typeof k === "string" && k.startsWith("tmdb:") && v && typeof v === "object") {
          meta.set(k, {
            title: String(v.title || "").trim(),
            poster_path: v.poster_path || null,
            media: v.media === "tv" ? "tv" : v.media === "movie" ? "movie" : null,
          });
        }
      }
    }
  } catch {
    /* ignore */
  }
  return meta;
}

function loadSelected() {
  const raw = JSON.parse(localStorage.getItem("nuvio_selected") || "[]");
  const keys = raw
    .map((k) => (typeof k === "string" ? k : k?.key))
    .filter((k) => typeof k === "string" && k.startsWith("tmdb:"));
  const unique = [...new Set(keys)];
  if (unique.length !== raw.length || raw.some((x) => typeof x !== "string")) {
    localStorage.setItem("nuvio_selected", JSON.stringify(unique));
  }
  return new Set(unique);
}

export const state = {
  /** Marcações persistem neste navegador/dispositivo (localStorage). */
  selected: loadSelected(),
  selectedMeta: loadSelectedMeta(),
  tab: "explore",
  apiKey: localStorage.getItem("tmdb_api_key") || "",
  geminiApiKey: localStorage.getItem("gemini_api_key") || "",
  hfApiKey: localStorage.getItem("nuvio_hf_api_key") || "",
  browse: {
    type: "all",
    genre: "",
    sort: "popularity.desc",
    query: "",
    page: 0,
    items: [],
    totalPages: 1,
    loading: false,
    done: false,
    gen: 0,
  },
  suggestRanked: [],
  suggestLoading: false,
  tasteOpts: loadTasteOpts(),
};

const tmdbCache = new Map();
const scrollSentinels = new Map();

export function tmdbRefKey(media, id) {
  return `tmdb:${media}:${id}`;
}

export function normTitle(t) {
  return (t || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
}

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function posterUrl(path, large = false) {
  return path ? `${large ? IMG_W500 : IMG_W342}${path}` : "";
}

export function backdropUrl(path) {
  return path ? `${IMG_W780}${path}` : "";
}

export function profileUrl(path) {
  return path ? `${IMG_PROFILE}${path}` : "";
}

function langLabel(iso) {
  if (!iso) return "";
  if (iso === "pt") return "PT-BR";
  if (iso === "en") return "EN";
  return iso.toUpperCase();
}

function normalizeVideoSite(site) {
  const s = (site || "").toLowerCase();
  if (s === "youtube") return "youtube";
  if (s === "vimeo") return "vimeo";
  return "";
}

function pickTrailers(results) {
  if (!results?.length) return [];
  const playable = results.filter((v) => v?.key && normalizeVideoSite(v.site));
  const score = (v) => {
    const lang = (v.iso_639_1 || "").toLowerCase();
    let s = 0;
    if (lang === "pt") s += 120;
    else if (lang === "en") s += 40;
    else if (lang) s += 10;
    if (/brasil|dublado|legendado|portugu/i.test(v.name || "")) s += 35;
    if (v.type === "Trailer") s += 40;
    else if (v.type === "Teaser") s += 25;
    else if (v.type === "Clip") s += 10;
    else if (v.type === "Featurette") s += 8;
    if (normalizeVideoSite(v.site) === "youtube") s += 5;
    return s;
  };
  return [...playable]
    .sort((a, b) => score(b) - score(a))
    .slice(0, 8)
    .map((v) => ({
      key: v.key,
      site: normalizeVideoSite(v.site),
      name: v.name || v.type || "Vídeo",
      type: v.type,
      lang: langLabel(v.iso_639_1),
    }));
}

function pickBackdrops(data) {
  const backs = data.images?.backdrops || [];
  const unique = [];
  const seen = new Set();
  for (const b of backs) {
    if (!b.file_path || seen.has(b.file_path)) continue;
    seen.add(b.file_path);
    unique.push(b.file_path);
    if (unique.length >= 18) break;
  }
  return unique;
}

function saveSelected() {
  localStorage.setItem("nuvio_selected", JSON.stringify([...state.selected]));
  const metaObj = {};
  for (const key of state.selected) {
    const m = state.selectedMeta.get(key);
    if (m) metaObj[key] = m;
  }
  localStorage.setItem("nuvio_selected_meta", JSON.stringify(metaObj));
}

export function parseRefKey(key) {
  if (!key?.startsWith("tmdb:")) return null;
  const [, media, id] = key.split(":");
  if (!media || !id) return null;
  return { media, id: Number(id) };
}

export function getSelectedEntries() {
  const out = [];
  for (const key of state.selected) {
    const ref = parseRefKey(key);
    if (!ref) continue;
    const m = state.selectedMeta.get(key);
    out.push({
      key,
      media: ref.media,
      id: ref.id,
      title: m?.title || `TMDB #${ref.id}`,
      poster_path: m?.poster_path || null,
    });
  }
  return out;
}

export async function hydrateSelectedMeta(keys = null) {
  const list = keys ? [...keys] : [...state.selected];
  const pending = list.filter((key) => {
    const m = state.selectedMeta.get(key);
    return !m?.title || m.title.startsWith("TMDB #");
  });
  await Promise.all(
    pending.map(async (key) => {
      const ref = parseRefKey(key);
      if (!ref) return;
      try {
        const data = await fetchDetailCore(ref.media, ref.id);
        state.selectedMeta.set(key, {
          title: data.title || data.name || `TMDB #${ref.id}`,
          poster_path: data.poster_path || null,
          media: ref.media,
        });
      } catch {
        /* keep placeholder */
      }
    }),
  );
  saveSelected();
}

export function applyRuntimeConfig() {
  const cfg = globalThis.__NUVIO_CONFIG__ || {};
  if (cfg.tmdbApiKey) {
    state.apiKey = String(cfg.tmdbApiKey).trim();
    localStorage.setItem("tmdb_api_key", state.apiKey);
  }
  if (cfg.geminiApiKey) {
    state.geminiApiKey = String(cfg.geminiApiKey).trim();
    localStorage.setItem("gemini_api_key", state.geminiApiKey);
  }
  if (cfg.geminiModel) {
    state.geminiModel = String(cfg.geminiModel).trim();
    globalThis.__nuvioGeminiModel = state.geminiModel;
  }
  if (cfg.hfApiKey) {
    state.hfApiKey = String(cfg.hfApiKey).trim();
    localStorage.setItem("nuvio_hf_api_key", state.hfApiKey);
  }
  if (cfg.hfModel) {
    state.hfModel = String(cfg.hfModel).trim();
    globalThis.__nuvioHfModel = state.hfModel;
  }
  if (cfg.suggestProvider && SUGGEST_PROVIDER_CHOICES.includes(cfg.suggestProvider)) {
    state.tasteOpts.suggestProvider = cfg.suggestProvider;
  }
}

export function applyKeyFromUrl() {
  const p = new URLSearchParams(location.search);
  const tmdb = p.get("key") || p.get("tmdb");
  const gemini = p.get("gemini") || p.get("gkey");
  const hf = p.get("hf") || p.get("hfkey");
  if (tmdb) {
    state.apiKey = tmdb.trim();
    localStorage.setItem("tmdb_api_key", state.apiKey);
  }
  if (gemini) {
    state.geminiApiKey = gemini.trim();
    localStorage.setItem("gemini_api_key", state.geminiApiKey);
  }
  if (hf) {
    state.hfApiKey = hf.trim();
    localStorage.setItem("nuvio_hf_api_key", state.hfApiKey);
  }
  if (tmdb || gemini || hf) {
    history.replaceState({}, "", location.pathname + location.hash);
  }
}

async function tmdbFetch(path) {
  const key = state.apiKey;
  if (!key) throw new Error("Configure a API key do TMDB.");
  const cacheKey = path;
  if (tmdbCache.has(cacheKey)) return tmdbCache.get(cacheKey);
  const url = `${TMDB}${path}${path.includes("?") ? "&" : "?"}api_key=${encodeURIComponent(key)}&language=${LANG}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  const data = await res.json();
  tmdbCache.set(cacheKey, data);
  return data;
}

/** TMDB com pt-BR costuma devolver poucos/zero vídeos; mescla en-US + pt-BR. */
async function tmdbFetchVideos(media, id) {
  const cacheKey = `videos-merged:${media}:${id}`;
  if (tmdbCache.has(cacheKey)) return tmdbCache.get(cacheKey);

  const key = state.apiKey;
  if (!key) throw new Error("Configure a API key do TMDB.");
  const base = `${TMDB}/${media}/${id}/videos?api_key=${encodeURIComponent(key)}`;

  const read = async (lang) => {
    try {
      const res = await fetch(`${base}&language=${encodeURIComponent(lang)}`);
      if (!res.ok) return { results: [] };
      return res.json();
    } catch {
      return { results: [] };
    }
  };

  const [en, pt] = await Promise.all([read("en-US"), read("pt-BR")]);
  const byId = new Map();
  for (const v of [...(en.results || []), ...(pt.results || [])]) {
    if (!v?.key) continue;
    const site = normalizeVideoSite(v.site);
    if (!site) continue;
    byId.set(`${site}:${v.key}`, { ...v, site: v.site || (site === "youtube" ? "YouTube" : "Vimeo") });
  }

  const data = { id, results: [...byId.values()] };
  tmdbCache.set(cacheKey, data);
  return data;
}

export function mediaYear(data, media) {
  const d = media === "tv" ? data.first_air_date : data.release_date;
  return d ? Number(d.slice(0, 4)) : 0;
}

function mapSearchHit(r, media) {
  const m = media === "tv" ? "tv" : "movie";
  return {
    title: r.title || r.name || "",
    media: m,
    year: mediaYear(r, m),
    poster_path: r.poster_path || null,
  };
}

/** Autocomplete TMDB enquanto digita (mín. 2 caracteres). */
export async function fetchSearchSuggestions(query, limit = 8) {
  const q = query.trim();
  if (q.length < 2 || !state.apiKey) return [];
  const type = state.browse.type;
  const enc = encodeURIComponent(q);
  let hits = [];

  if (type === "movie") {
    const data = await tmdbFetch(`/search/movie?query=${enc}&include_adult=false&page=1`);
    hits = (data.results || []).map((r) => mapSearchHit(r, "movie"));
  } else if (type === "tv") {
    const data = await tmdbFetch(`/search/tv?query=${enc}&include_adult=false&page=1`);
    hits = (data.results || []).map((r) => mapSearchHit(r, "tv"));
  } else {
    const data = await tmdbFetch(`/search/multi?query=${enc}&include_adult=false&page=1`);
    hits = (data.results || [])
      .filter((r) => r.media_type === "movie" || r.media_type === "tv")
      .map((r) => mapSearchHit(r, r.media_type));
  }

  return hits.filter((h) => h.title).slice(0, limit);
}

function mergeDetailPayload(core, imagesRes, videosRes, creditsRes) {
  return {
    ...core,
    credits: creditsRes,
    images: {
      backdrops: imagesRes.backdrops || [],
      posters: imagesRes.posters || [],
    },
    videos: videosRes,
  };
}

export async function fetchDetailCore(media, id) {
  return tmdbFetch(`/${media}/${id}?append_to_response=external_ids,keywords`);
}

function settleEnrich(p) {
  return p.catch(() => null);
}

export function fetchDetailEnrichment(media, id) {
  return Promise.all([
    settleEnrich(tmdbFetch(`/${media}/${id}/images`)),
    settleEnrich(tmdbFetchVideos(media, id)),
    settleEnrich(tmdbFetch(`/${media}/${id}/credits`)),
  ]).then(([images, videos, credits]) => ({
    images: images || { backdrops: [], posters: [] },
    videos: videos || { results: [] },
    credits: credits || { cast: [], crew: [] },
  }));
}

/** Carrega núcleo + imagens/vídeos/elenco em paralelo (3 pedidos + 1 núcleo). */
export async function fetchFullDetail(media, id) {
  const enrichP = fetchDetailEnrichment(media, id);
  const core = await fetchDetailCore(media, id);
  const enrich = await enrichP;
  return mergeDetailPayload(core, enrich.images, enrich.videos, enrich.credits);
}

/** Texto e ficha primeiro; mídia pesada em seguida (mesmo paralelismo do enrich). */
export async function fetchDetailStaged(media, id, onStage) {
  const enrichP = fetchDetailEnrichment(media, id);
  const core = await fetchDetailCore(media, id);
  const emptyMedia = {
    ...core,
    credits: { cast: [] },
    images: { backdrops: [], posters: [] },
    videos: { results: [] },
  };
  onStage(formatDetail(emptyMedia, media), "core");
  const enrich = await enrichP;
  const full = mergeDetailPayload(core, enrich.images, enrich.videos, enrich.credits);
  onStage(formatDetail(full, media), "full");
}

export function formatDetail(data, media) {
  const genres = (data.genres || []).map((g) => g.name);
  const imdb = data.external_ids?.imdb_id;
  const year = mediaYear(data, media);
  const vote = data.vote_average?.toFixed(1) || "—";
  const votes = data.vote_count ? data.vote_count.toLocaleString("pt-BR") : "0";

  const rows = [];
  rows.push({ k: "Nota TMDB", v: `★ ${vote} (${votes} votos)` });
  if (year) rows.push({ k: "Ano", v: String(year) });
  if (genres.length) rows.push({ k: "Gêneros", v: genres.join(", ") });

  if (media === "tv") {
    if (data.number_of_seasons != null) rows.push({ k: "Temporadas", v: String(data.number_of_seasons) });
    if (data.number_of_episodes != null) rows.push({ k: "Episódios", v: String(data.number_of_episodes) });
    if (data.episode_run_time?.[0]) rows.push({ k: "Duração", v: `~${data.episode_run_time[0]} min/ep` });
    if (data.status) rows.push({ k: "Status", v: TV_STATUS[data.status] || data.status });
    if (data.networks?.[0]?.name) rows.push({ k: "Emissora", v: data.networks[0].name });
    if (data.created_by?.length) rows.push({ k: "Criado por", v: data.created_by.map((c) => c.name).join(", ") });
  } else if (data.runtime) {
    const h = Math.floor(data.runtime / 60);
    const m = data.runtime % 60;
    rows.push({ k: "Duração", v: h ? `${h}h ${m}min` : `${m}min` });
  }

  const cast = (data.credits?.cast || []).slice(0, 18).map((c) => ({
    name: c.name,
    character: c.character,
    profile_path: c.profile_path,
  }));

  const backdrops = pickBackdrops(data);
  return {
    title: data.title || data.name,
    overview: data.overview || data.tagline || "",
    poster_path: data.poster_path,
    hero_backdrop: backdrops[0] || null,
    genres,
    rows,
    cast,
    backdrops,
    trailers: pickTrailers(data.videos?.results),
    tmdb_url: `https://www.themoviedb.org/${media}/${data.id}`,
    imdb_url: imdb ? `https://www.imdb.com/title/${imdb}/` : null,
    media,
  };
}

/* ——— Sugestões (Gemini + TMDB para capas) ——— */

function resolveSelectedRefs(limit = 12) {
  const resolved = [];
  for (const key of state.selected) {
    if (resolved.length >= limit) break;
    if (!key.startsWith("tmdb:")) continue;
    const [, media, id] = key.split(":");
    if (media && id) resolved.push({ media, id: Number(id) });
  }
  return resolved;
}

async function fetchReferenceSummaries(refs) {
  return Promise.all(
    refs.map(async (r) => {
      const data = await fetchDetailCore(r.media, r.id);
      const genres = (data.genres || []).map((g) => g.name);
      return {
        title: data.title || data.name,
        media: r.media,
        year: mediaYear(data, r.media),
        genres,
        overview: (data.overview || "").slice(0, 160),
      };
    }),
  );
}

async function attachTmdbMatches(suggestions, onStage) {
  const total = suggestions.length;
  if (!total) return [];
  const slots = new Array(total).fill(null);
  let next = 0;
  let done = 0;
  const concurrency = 5;

  const runAt = async (i) => {
    const hit = await searchTmdbMatch(suggestions[i]);
    done += 1;
    if (hit) {
      slots[i] = hit;
      state.suggestRanked = slots.filter((x) => x);
      onStage?.(`Capas TMDB: ${done}/${total}`, 3, {
        phase: "tmdb",
        item: hit,
        index: i,
        done,
        total,
      });
    } else {
      onStage?.(`Capas TMDB: ${done}/${total}`, 3, { phase: "tmdb", done, total });
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, total) }, async () => {
      while (next < total) {
        const i = next;
        next += 1;
        if (i >= total) break;
        await runAt(i);
      }
    }),
  );

  return slots.filter((x) => x);
}

function tastePromptLines() {
  const o = state.tasteOpts;
  const lines = [];
  if (o.preferRecent) lines.push("Priorize títulos dos últimos ~8 anos quando fizer sentido.");
  else lines.push("Ano de lançamento pode variar livremente.");
  if (o.avoidBlockbuster) lines.push("Evite só os blockbusters óbvios e genéricos; prefira achados e obras com personalidade.");
  if (o.onlySeries) lines.push("Recomende APENAS séries de TV.");
  else if (o.onlyMovies) lines.push("Recomende APENAS filmes.");
  return lines.join("\n");
}

async function searchTmdbMatch(suggestion) {
  const media = suggestion.media === "tv" ? "tv" : "movie";
  const q = suggestion.title.trim();
  if (!q) return null;
  const endpoint = media === "tv" ? "/search/tv" : "/search/movie";
  const data = await tmdbFetch(
    `${endpoint}?query=${encodeURIComponent(q)}&include_adult=false&page=1`,
  );
  const results = data.results || [];
  if (!results.length) return null;
  const wantYear = suggestion.year ? Number(suggestion.year) : 0;
  let best = results[0];
  if (wantYear > 0) {
    const close = results.find((r) => {
      const y = mediaYear(r, media);
      return y && Math.abs(y - wantYear) <= 1;
    });
    if (close) best = close;
  }
  return {
    id: best.id,
    media,
    title: best.title || best.name,
    poster_path: best.poster_path,
    overview: best.overview || suggestion.reason || "",
    vote: best.vote_average || 0,
    year: mediaYear(best, media) || wantYear,
    reason: suggestion.reason || "",
    enriched: false,
  };
}

export async function buildGeminiSuggestions(onStage) {
  const refs = resolveSelectedRefs();
  if (!refs.length) {
    throw new Error("Marque pelo menos um título em Explorar (toque no card).");
  }
  if (!state.apiKey) throw new Error("Salve a API key do TMDB para buscar capas e detalhes.");
  const provider = state.tasteOpts.suggestProvider || "auto";
  const hasGemini = !!state.geminiApiKey;
  const hasHf = !!state.hfApiKey;
  if (provider === "gemini" && !hasGemini) throw new Error("Salve a chave Gemini em Ajustes.");
  if (provider === "huggingface" && !hasHf) {
    throw new Error("Salve o token Hugging Face em Ajustes (grátis em huggingface.co/settings/tokens).");
  }
  if (provider === "auto" && !hasGemini && !hasHf) {
    throw new Error("Salve Gemini e/ou token Hugging Face em Ajustes para sugerir.");
  }

  const suggestCount = state.tasteOpts.suggestCount || 20;

  state.suggestLoading = true;
  try {
    onStage?.("Lendo suas referências…", 0);
    const summaries = await fetchReferenceSummaries(refs);

    onStage?.("Preparando pedido pro Gemini…", 1);
    const refBlock = summaries
      .map(
        (s, i) =>
          `${i + 1}. ${s.title} (${s.media === "tv" ? "série" : "filme"}${s.year ? `, ${s.year}` : ""}) — gêneros: ${s.genres.join(", ") || "—"}. ${s.overview}`,
      )
      .join("\n");

    const system = `Você é curador de filmes e séries. Responda SOMENTE JSON válido no formato:
{"suggestions":[{"title":"...","media":"movie"|"tv","year":2020,"reason":"1 frase em pt-BR"}]}
Regras: exatamente ${suggestCount} sugestões; títulos reais; não repetir referências; reasons curtas e específicas.`;

    const user = `Preferências do usuário:
${tastePromptLines()}

Referências marcadas:
${refBlock}

Sugira títulos que combinem com esse gosto.`;

    const providerLabel =
      provider === "huggingface" ? "Hugging Face" : provider === "gemini" ? "Gemini" : "IA (HF → Gemini)";
    onStage?.(`Consultando ${providerLabel}…`, 2);
    const parsed = await generateSuggestionsJson(
      provider,
      { geminiKey: state.geminiApiKey, hfKey: state.hfApiKey },
      user,
      system,
      (info) => {
        onStage?.(info.message || `Aguardando ${providerLabel}…`, 2, { geminiRetry: true });
      },
    );
    const rawList = Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
    const list = rawList.slice(0, suggestCount);
    if (!list.length) throw new Error("Gemini não sugeriu nada — marque outras referências.");

    onStage?.(`Buscando ${list.length} capas no TMDB…`, 3, { phase: "tmdb" });
    const ranked = await attachTmdbMatches(list, onStage);

    if (!ranked.length) {
      throw new Error("Não achei os títulos no TMDB. Tente Sugerir de novo.");
    }

    state.suggestRanked = ranked;
    return ranked;
  } finally {
    state.suggestLoading = false;
  }
}

/* ——— UI helpers ——— */

export function toggleSelected(key, meta = null) {
  if (state.selected.has(key)) {
    state.selected.delete(key);
    state.selectedMeta.delete(key);
  } else {
    state.selected.add(key);
    if (meta) {
      state.selectedMeta.set(key, {
        title: String(meta.title || "").trim(),
        poster_path: meta.poster_path || null,
        media: meta.media === "tv" ? "tv" : meta.media === "movie" ? "movie" : null,
      });
    }
  }
  saveSelected();
}

export function removeSelected(key) {
  if (!state.selected.has(key)) return false;
  state.selected.delete(key);
  state.selectedMeta.delete(key);
  saveSelected();
  return true;
}

export function clearAllSelections() {
  if (!state.selected.size) return false;
  state.selected.clear();
  state.selectedMeta.clear();
  saveSelected();
  return true;
}

export function setupInfiniteScroll(sentinel, onLoad) {
  if (!sentinel) return;
  const prev = scrollSentinels.get(sentinel);
  if (prev) prev.disconnect();
  const obs = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) onLoad();
    },
    { root: null, rootMargin: "600px 0px", threshold: 0 },
  );
  obs.observe(sentinel);
  scrollSentinels.set(sentinel, obs);
}

export function sentinelInView(el) {
  if (!el || el.hidden) return false;
  const r = el.getBoundingClientRect();
  return r.top <= window.innerHeight + 600;
}

function normalizeTmdbResult(r, media) {
  const title = r.title || r.name || "";
  return {
    id: r.id,
    media,
    title,
    overview: r.overview || "",
    poster_path: r.poster_path,
    vote: r.vote_average || 0,
    year: mediaYear(r, media),
    genre_ids: r.genre_ids || [],
    refKey: tmdbRefKey(media, r.id),
  };
}

export function resetBrowse() {
  state.browse.gen = (state.browse.gen || 0) + 1;
  state.browse.page = 0;
  state.browse.items = [];
  state.browse.done = false;
  state.browse.totalPages = 1;
  state.browse.loading = false;
}

async function fetchBrowseRawPage(page) {
  const b = state.browse;
  const q = b.query.trim();
  let batch = [];
  let maxPages = 1;

  if (q.length >= 2) {
    if (b.type === "all" || b.type === "movie") {
      const data = await tmdbFetch(
        `/search/movie?query=${encodeURIComponent(q)}&page=${page}&include_adult=false`,
      );
      batch.push(...(data.results || []).map((r) => normalizeTmdbResult(r, "movie")));
      maxPages = Math.max(maxPages, data.total_pages || 1);
    }
    if (b.type === "all" || b.type === "tv") {
      const data = await tmdbFetch(
        `/search/tv?query=${encodeURIComponent(q)}&page=${page}&include_adult=false`,
      );
      batch.push(...(data.results || []).map((r) => normalizeTmdbResult(r, "tv")));
      maxPages = Math.max(maxPages, data.total_pages || 1);
    }
    if (b.type === "all") batch.sort((a, c) => (c.vote || 0) - (a.vote || 0));
  } else {
    const genre = b.genre ? `&with_genres=${b.genre}` : "";
    const sortMovie = b.sort === "first_air_date.desc" ? "primary_release_date.desc" : b.sort;
    const sortTv = b.sort === "primary_release_date.desc" ? "first_air_date.desc" : b.sort;
    if (b.type === "all" || b.type === "movie") {
      const data = await tmdbFetch(
        `/discover/movie?sort_by=${sortMovie}&page=${page}&vote_count.gte=80&without_genres=99${genre}`,
      );
      batch.push(...(data.results || []).map((r) => normalizeTmdbResult(r, "movie")));
      maxPages = Math.max(maxPages, data.total_pages || 1);
    }
    if (b.type === "all" || b.type === "tv") {
      const data = await tmdbFetch(
        `/discover/tv?sort_by=${sortTv}&page=${page}&vote_count.gte=30&without_genres=99${genre}`,
      );
      batch.push(...(data.results || []).map((r) => normalizeTmdbResult(r, "tv")));
      maxPages = Math.max(maxPages, data.total_pages || 1);
    }
  }

  return { batch, maxPages };
}

export async function fetchBrowsePage() {
  const b = state.browse;
  if (b.loading || b.done) return [];
  if (!state.apiKey) throw new Error("Salve a API key do TMDB para explorar o catálogo.");

  const gen = b.gen;
  b.loading = true;
  try {
    const acc = [];
    for (let attempt = 0; attempt < 8 && acc.length < PAGE_SIZE; attempt += 1) {
      if (gen !== state.browse.gen) return [];
      const page = b.page + 1;
      const { batch: raw, maxPages } = await fetchBrowseRawPage(page);
      if (gen !== state.browse.gen) return [];
      b.page = page;
      b.totalPages = maxPages;

      if (!raw.length || page >= maxPages) b.done = true;

      const seen = new Set(b.items.map((i) => i.refKey));
      const filtered = raw.filter((i) => {
        if (seen.has(i.refKey)) return false;
        seen.add(i.refKey);
        return true;
      });

      b.items.push(...filtered);
      acc.push(...filtered);

      if (b.done) break;
      if (filtered.length > 0) break;
    }
    return acc;
  } finally {
    if (gen === state.browse.gen) b.loading = false;
  }
}

export function genreOptionsForBrowse() {
  const t = state.browse.type;
  if (t === "movie") return MOVIE_GENRES;
  if (t === "tv") return TV_GENRES;
  const merged = new Map();
  for (const g of [...MOVIE_GENRES, ...TV_GENRES]) merged.set(g.id, g);
  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}