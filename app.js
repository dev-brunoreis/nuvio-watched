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

export const state = {
  catalog: [],
  watchedTitles: new Set(),
  /** Marcações persistem neste navegador/dispositivo (localStorage). */
  selected: new Set(JSON.parse(localStorage.getItem("nuvio_selected") || "[]")),
  filterType: "all",
  search: "",
  sort: "title",
  tab: "explore",
  apiKey: localStorage.getItem("tmdb_api_key") || "",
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
    hideWatched: false,
  },
  suggestRanked: [],
  suggestShown: 0,
  suggestLoading: false,
  suggestDone: false,
  taste: null,
  tasteOpts: {
    preferRecent: true,
    avoidBlockbuster: true,
    onlySeries: false,
    onlyMovies: false,
  },
};

const tmdbCache = new Map();
const resolveCache = new Map();
let posterObserver;
const scrollSentinels = new Map();

export function itemKey(item) {
  return item.imdb_id || `t:${item.title}`;
}

export function tmdbRefKey(media, id) {
  return `tmdb:${media}:${id}`;
}

export function isWatchedTitle(title) {
  return state.watchedTitles.has(normTitle(title));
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

function pickTrailers(results) {
  if (!results?.length) return [];
  const yt = results.filter((v) => v.site === "YouTube");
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
    return s;
  };
  return [...yt]
    .sort((a, b) => score(b) - score(a))
    .slice(0, 8)
    .map((v) => ({
      key: v.key,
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
}

export function applyRuntimeConfig() {
  const k = globalThis.__NUVIO_CONFIG__?.tmdbApiKey;
  if (!k) return;
  state.apiKey = String(k).trim();
  localStorage.setItem("tmdb_api_key", state.apiKey);
}

export function applyKeyFromUrl() {
  const p = new URLSearchParams(location.search);
  const k = p.get("key") || p.get("tmdb");
  if (k) {
    state.apiKey = k.trim();
    localStorage.setItem("tmdb_api_key", state.apiKey);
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

export async function resolveTmdb(item) {
  const k = itemKey(item);
  if (resolveCache.has(k)) return resolveCache.get(k);
  if (!item.imdb_id) {
    resolveCache.set(k, null);
    return null;
  }
  const data = await tmdbFetch(`/find/${item.imdb_id}?external_source=imdb_id`);
  let resolved = null;
  if (item.type === "series") {
    const tv = data.tv_results?.[0];
    if (tv) resolved = { id: tv.id, media: "tv", poster_path: tv.poster_path, overview: tv.overview };
  } else {
    const m = data.movie_results?.[0];
    if (m) resolved = { id: m.id, media: "movie", poster_path: m.poster_path, overview: m.overview };
  }
  resolveCache.set(k, resolved);
  return resolved;
}

export function mediaYear(data, media) {
  const d = media === "tv" ? data.first_air_date : data.release_date;
  return d ? Number(d.slice(0, 4)) : 0;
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

export function fetchDetailEnrichment(media, id) {
  return Promise.all([
    tmdbFetch(`/${media}/${id}/images`),
    tmdbFetch(`/${media}/${id}/videos`),
    tmdbFetch(`/${media}/${id}/credits`),
  ]).then(([images, videos, credits]) => ({ images, videos, credits }));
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

export function filteredCatalog() {
  const q = normTitle(state.search);
  let items = state.catalog.filter((item) => {
    if (state.filterType !== "all" && item.type !== state.filterType) return false;
    if (q && !normTitle(item.title).includes(q)) return false;
    return true;
  });
  items = [...items];
  if (state.sort === "title") items.sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
  else if (state.sort === "eps") items.sort((a, b) => (b.watched_episodes || 0) - (a.watched_episodes || 0));
  return items;
}

/* ——— Recomendações ——— */

async function fetchTitleProfile(media, id) {
  const data = await tmdbFetch(`/${media}/${id}?append_to_response=keywords`);
  const kw = data.keywords?.keywords || data.keywords?.results || [];
  return {
    genre_ids: (data.genres || []).map((g) => g.id),
    keyword_ids: new Set(kw.map((k) => k.id)),
    year: mediaYear(data, media),
  };
}

function buildTaste(profiles) {
  const genres = new Map();
  const keywords = new Map();
  for (const p of profiles) {
    for (const g of p.genre_ids) genres.set(g, (genres.get(g) || 0) + 1);
    for (const k of p.keyword_ids) keywords.set(k, (keywords.get(k) || 0) + 1);
  }
  const topGenres = [...genres.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id]) => id);
  return { genres, keywords, topGenres };
}

function genreAffinity(genreIds, taste) {
  let sum = 0;
  for (const g of genreIds || []) sum += taste.genres.get(g) || 0;
  return sum;
}

function discoverGenreParam(taste) {
  const ranked = [...taste.genres.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked.length >= 2 && ranked[1][1] >= ranked[0][1] - 1) return `${ranked[0][0]},${ranked[1][0]}`;
  return ranked.slice(0, 2).map(([id]) => id).join("|");
}

async function discoverPage(media, taste, page) {
  const genreParam = discoverGenreParam(taste);
  if (!genreParam) return [];
  const y = new Date().getFullYear();
  const gte = state.tasteOpts.preferRecent ? `${y - 8}-01-01` : "1990-01-01";
  const path =
    media === "tv"
      ? `/discover/tv?with_genres=${genreParam}&first_air_date.gte=${gte}&sort_by=vote_average.desc&vote_count.gte=80&without_genres=99&page=${page}`
      : `/discover/movie?with_genres=${genreParam}&primary_release_date.gte=${gte}&sort_by=vote_average.desc&vote_count.gte=200&without_genres=99&page=${page}`;
  const data = await tmdbFetch(path);
  return (data.results || []).map((r) => ({ ...r, media, _w: 1.1 }));
}

async function fetchRelated(media, id) {
  const rec = await tmdbFetch(`/${media}/${id}/recommendations`);
  const sim = await tmdbFetch(`/${media}/${id}/similar`);
  const out = [];
  for (const r of rec.results || []) out.push({ ...r, media, _w: 2 });
  for (const r of (sim.results || []).slice(0, 6)) out.push({ ...r, media, _w: 0.55 });
  return out;
}

function scoreRaw(r, media, taste) {
  const gAff = genreAffinity(r.genre_ids, taste);
  if (gAff < 1) return null;
  const year = mediaYear(r, media);
  const now = new Date().getFullYear();
  let score = r._w || 1;
  score += gAff * 2.2;
  if (state.tasteOpts.preferRecent) {
    if (year >= now - 3) score += 2;
    else if (year >= now - 8) score += 1.2;
    else if (year > 0 && year < now - 15) score -= 1.5;
  }
  const pop = r.popularity || 0;
  const votes = r.vote_count || 0;
  if (state.tasteOpts.avoidBlockbuster && votes > 4000 && gAff < 2) score -= 3;
  if (state.tasteOpts.avoidBlockbuster && pop > 120 && gAff < 2) score -= (pop - 120) / 60;
  if ((r.vote_average || 0) >= 7) score += 0.4;
  return { score, gAff, year };
}

function wantMedia() {
  const { onlySeries, onlyMovies } = state.tasteOpts;
  const types = [...state.selected].map((key) => {
    if (key.startsWith("tmdb:tv:")) return "series";
    if (key.startsWith("tmdb:movie:")) return "movie";
    const item = state.catalog.find((i) => itemKey(i) === key);
    return item?.type;
  }).filter(Boolean);
  const allSeries = types.length > 0 && types.every((t) => t === "series");
  const allMovies = types.length > 0 && types.every((t) => t === "movie");
  return {
    tv: onlySeries || (!onlyMovies && (allSeries || !allMovies)),
    movie: onlyMovies || (!onlySeries && (allMovies || !allSeries)),
  };
}

async function resolveSelectedRefs(limit = 10) {
  const resolved = [];
  for (const key of state.selected) {
    if (resolved.length >= limit) break;
    if (key.startsWith("tmdb:")) {
      const [, media, id] = key.split(":");
      if (media && id) resolved.push({ media, id: Number(id) });
      continue;
    }
    const item = state.catalog.find((i) => itemKey(i) === key);
    if (!item?.imdb_id) continue;
    const r = await resolveTmdb(item);
    if (r) resolved.push({ media: r.media, id: r.id });
  }
  return resolved;
}

export async function buildSuggestionPool() {
  const resolved = await resolveSelectedRefs(10);
  if (!resolved.length) {
    throw new Error("Marque pelo menos um título (na Explorar ou em Nuvio) para definir seu gosto.");
  }

  const profiles = await Promise.all(resolved.map((r) => fetchTitleProfile(r.media, r.id)));
  const taste = buildTaste(profiles);
  state.taste = taste;

  const scores = new Map();
  const { tv, movie } = wantMedia();

  const ingest = (list, mediaHint) => {
    for (const r of list) {
      const media = r.media_type || r.media || mediaHint;
      if (tv && media !== "tv" && !movie) continue;
      if (movie && media !== "movie" && !tv) continue;
      if (state.tasteOpts.onlySeries && media !== "tv") continue;
      if (state.tasteOpts.onlyMovies && media !== "movie") continue;

      const title = normTitle(r.title || r.name);
      if (state.watchedTitles.has(title)) continue;

      const scored = scoreRaw(r, media, taste);
      if (!scored) continue;

      const id = `${media}:${r.id}`;
      const vote = r.vote_average || 0;
      const prev = scores.get(id);
      if (prev) {
        prev.score += scored.score;
        prev.vote = Math.max(prev.vote, vote);
        prev.gAff = Math.max(prev.gAff, scored.gAff);
      } else {
        scores.set(id, {
          id: r.id,
          media,
          title: r.title || r.name,
          overview: r.overview,
          poster_path: r.poster_path,
          genre_ids: r.genre_ids,
          vote,
          score: scored.score,
          gAff: scored.gAff,
          year: scored.year,
          enriched: false,
        });
      }
    }
  };

  for (const r of resolved) {
    ingest(await fetchRelated(r.media, r.id));
  }
  if (tv) ingest(await discoverPage("tv", taste, 1), "tv");
  if (movie) ingest(await discoverPage("movie", taste, 1), "movie");

  state.suggestRanked = [...scores.values()].sort(
    (a, b) => b.score - a.score || b.gAff - a.gAff || b.vote - a.vote,
  );
  state.suggestShown = 0;
  state.suggestDone = false;
  state.discoverPageTv = 1;
  state.discoverPageMovie = 1;
}

export async function loadMoreSuggestions(onStatus) {
  if (state.suggestLoading) return;
  if (state.suggestShown >= state.suggestRanked.length && state.suggestDone) return;

  state.suggestLoading = true;
  try {
    if (state.suggestShown >= state.suggestRanked.length && state.taste && !state.suggestDone) {
      onStatus?.("Buscando mais títulos parecidos…");
      const { tv, movie } = wantMedia();
      const scores = new Map(state.suggestRanked.map((s) => [`${s.media}:${s.id}`, s]));
      if (tv) {
        state.discoverPageTv = (state.discoverPageTv || 1) + 1;
        const more = await discoverPage("tv", state.taste, state.discoverPageTv);
        if (!more.length) state.suggestDone = true;
        for (const r of more) {
          const media = "tv";
          if (state.watchedTitles.has(normTitle(r.name))) continue;
          const scored = scoreRaw(r, media, state.taste);
          if (!scored) continue;
          const id = `${media}:${r.id}`;
          if (!scores.has(id)) {
            scores.set(id, {
              id: r.id, media, title: r.name, overview: r.overview, poster_path: r.poster_path,
              genre_ids: r.genre_ids, vote: r.vote_average || 0, score: scored.score,
              gAff: scored.gAff, year: scored.year, enriched: false,
            });
          }
        }
      }
      if (movie && !state.suggestDone) {
        state.discoverPageMovie = (state.discoverPageMovie || 1) + 1;
        const more = await discoverPage("movie", state.taste, state.discoverPageMovie);
        if (!more.length && state.discoverPageTv > 3) state.suggestDone = true;
        for (const r of more) {
          const media = "movie";
          if (state.watchedTitles.has(normTitle(r.title))) continue;
          const scored = scoreRaw(r, media, state.taste);
          if (!scored) continue;
          const id = `${media}:${r.id}`;
          if (!scores.has(id)) {
            scores.set(id, {
              id: r.id, media, title: r.title, overview: r.overview, poster_path: r.poster_path,
              genre_ids: r.genre_ids, vote: r.vote_average || 0, score: scored.score,
              gAff: scored.gAff, year: scored.year, enriched: false,
            });
          }
        }
      }
      state.suggestRanked = [...scores.values()].sort(
        (a, b) => b.score - a.score || b.gAff - a.gAff || b.vote - a.vote,
      );
    }

    const slice = state.suggestRanked.slice(state.suggestShown, state.suggestShown + PAGE_SIZE);
    state.suggestShown += slice.length;
    await Promise.all(
      slice.map(async (entry) => {
        if (entry.enriched) return;
        const data = await fetchFullDetail(entry.media, entry.id);
        const d = formatDetail(data, entry.media);
        entry.overview = d.overview;
        entry.poster_path = entry.poster_path || data.poster_path;
        entry.genres = d.genres;
        entry.rows = d.rows;
        entry.cast = d.cast;
        entry.trailers = d.trailers;
        entry.backdrops = d.backdrops;
        entry.tmdb_url = d.tmdb_url;
        entry.imdb_url = d.imdb_url;
        entry.enriched = true;
      }),
    );
    return slice;
  } finally {
    state.suggestLoading = false;
  }
}

/* ——— UI helpers ——— */

export function toggleSelected(key) {
  if (state.selected.has(key)) state.selected.delete(key);
  else state.selected.add(key);
  saveSelected();
}

export function clearAllSelections() {
  if (!state.selected.size) return false;
  state.selected.clear();
  saveSelected();
  return true;
}

export function setupLazyPosters(root) {
  if (posterObserver) posterObserver.disconnect();
  posterObserver = new IntersectionObserver(
    (entries) => {
      for (const ent of entries) {
        if (!ent.isIntersecting) continue;
        const el = ent.target;
        posterObserver.unobserve(el);
        loadPosterForEl(el);
      }
    },
    { rootMargin: "200px 0px" },
  );
  root.querySelectorAll("[data-poster-key]").forEach((el) => posterObserver.observe(el));
}

async function loadPosterForEl(el) {
  const key = el.dataset.posterKey;
  const item = state.catalog.find((i) => itemKey(i) === key);
  if (!item?.imdb_id) return;
  try {
    const r = await resolveTmdb(item);
    if (r?.poster_path) {
      const img = document.createElement("img");
      img.src = posterUrl(r.poster_path);
      img.alt = "";
      img.loading = "lazy";
      el.replaceChildren(img);
      el.classList.add("has-img");
    }
  } catch {
    el.classList.add("poster-fail");
  }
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

export async function loadCatalog() {
  const res = await fetch("watched-unique.json");
  if (!res.ok) throw new Error("Não achei watched-unique.json");
  const data = await res.json();
  state.catalog = data.items || [];
  state.watchedTitles = new Set(state.catalog.map((i) => normTitle(i.title)));
}

export function counts() {
  const movies = state.catalog.filter((i) => i.type === "movie").length;
  const series = state.catalog.filter((i) => i.type === "series").length;
  return { movies, series, total: state.catalog.length };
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
    watched: isWatchedTitle(title),
    refKey: tmdbRefKey(media, r.id),
  };
}

export function resetBrowse() {
  state.browse.page = 0;
  state.browse.items = [];
  state.browse.done = false;
  state.browse.totalPages = 1;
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

  b.loading = true;
  try {
    const acc = [];
    for (let attempt = 0; attempt < 8 && acc.length < PAGE_SIZE; attempt += 1) {
      const page = b.page + 1;
      const { batch: raw, maxPages } = await fetchBrowseRawPage(page);
      b.page = page;
      b.totalPages = maxPages;

      if (!raw.length || page >= maxPages) b.done = true;

      const seen = new Set(b.items.map((i) => i.refKey));
      const filtered = raw.filter((i) => {
        if (seen.has(i.refKey)) return false;
        if (b.hideWatched && i.watched) return false;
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
    b.loading = false;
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