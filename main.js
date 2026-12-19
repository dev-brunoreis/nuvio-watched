import {
  state,
  applyKeyFromUrl,
  applyRuntimeConfig,
  escapeHtml,
  posterUrl,
  backdropUrl,
  profileUrl,
  toggleSelected,
  clearAllSelections,
  fetchDetailStaged,
  buildGeminiSuggestions,
  setupInfiniteScroll,
  sentinelInView,
  fetchBrowsePage,
  resetBrowse,
  genreOptionsForBrowse,
} from "./app.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let exploreBooted = false;
const LAYOUT_KEY = "nuvio_card_layout";
let cardLayout = localStorage.getItem(LAYOUT_KEY) === "list" ? "list" : "grid";
let sheetHistoryPushed = false;

function hashForTab(tab) {
  if (tab === "suggest") return "#sugestoes";
  return "";
}

function tabFromHash() {
  const h = (location.hash || "").replace(/^#/, "").toLowerCase();
  if (h === "assistidos") return "explore";
  if (h === "sugestoes") return "suggest";
  if (h === "detalhe") return state.tab;
  return "explore";
}

function syncTabHash(tab, replace = true) {
  const url = location.pathname + location.search + hashForTab(tab);
  const st = { ...(history.state || {}), nuvioTab: tab };
  if (replace) history.replaceState(st, "", url);
  else history.pushState(st, "", url);
}

const TAB_SUB = {
  explore: "Explorar catálogo TMDB",
  suggest: "Sugestões com Gemini 3",
};

function updateDockChrome(tab) {
  if (els.appBarSub) els.appBarSub.textContent = TAB_SUB[tab] || TAB_SUB.explore;
  if (els.btnSuggest) {
    els.btnSuggest.hidden = !state.selected.size;
    els.btnSuggest.textContent = tab === "suggest" && state.suggestRanked.length ? "Atualizar" : "Sugerir";
  }
}

const els = {
  tabs: $("#viewTabs"),
  exploreView: $("#viewExplore"),
  suggestView: $("#viewSuggest"),
  exploreGrid: $("#exploreGrid"),
  exploreSentinel: $("#exploreSentinel"),
  exploreStats: $("#exploreStats"),
  browseSearch: $("#browseSearch"),
  browseSearchForm: $("#browseSearchForm"),
  browseSearchClear: $("#browseSearchClear"),
  browseDiscoverRow: $("#browseDiscoverRow"),
  browseGenre: $("#browseGenre"),
  browseSort: $("#browseSort"),
  browseTypePills: $("#browseTypePills"),
  sugList: $("#sugList"),
  selBadge: $("#selBadge"),
  selChip: $("#selChip"),
  dockSel: $("#dockSel"),
  btnClearSel: $("#btnClearSel"),
  appBarSub: $("#appBarSub"),
  confirmModal: $("#confirmModal"),
  confirmDesc: $("#confirmDesc"),
  confirmCancel: $("#confirmCancel"),
  confirmOk: $("#confirmOk"),
  confirmBackdrop: $("#confirmBackdrop"),
  status: $("#statusLine"),
  sheet: $("#detailSheet"),
  sheetBody: $("#sheetBody"),
  sheetBackdrop: $("#sheetBackdrop"),
  sheetClose: $("#sheetClose"),
  sheetBack: $("#sheetBack"),
  btnSuggest: $("#btnSuggest"),
  suggestEmpty: $("#suggestEmpty"),
  suggestLoading: $("#suggestLoading"),
  suggestLoadingStep: $("#suggestLoadingStep"),
  suggestLoadingSteps: $("#suggestLoadingSteps"),
  apiKey: $("#apiKey"),
  geminiKey: $("#geminiKey"),
  btnSaveKey: $("#btnSaveKey"),
  keyHint: $("#keyHint"),
  tasteOpts: $("#tasteOpts"),
  settingsFold: $("#settingsFold"),
  layoutBtns: $$(".layout-btn"),
};

let confirmResolver = null;

function syncCardLayout() {
  const list = cardLayout === "list";
  els.exploreGrid.classList.toggle("is-list", list);
  els.sugList.classList.toggle("is-list", list);
  document.querySelectorAll(".layout-btn").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.layout === cardLayout);
  });
}

function setCardLayout(mode) {
  cardLayout = mode === "list" ? "list" : "grid";
  localStorage.setItem(LAYOUT_KEY, cardLayout);
  syncCardLayout();
}

function setTab(tab, { syncHash = true } = {}) {
  state.tab = tab;
  $$(".view-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.tab === tab));
  els.exploreView.hidden = tab !== "explore";
  els.suggestView.hidden = tab !== "suggest";
  updateDockChrome(tab);
  updateSelectionUI();
  if (syncHash && els.sheet.hidden) syncTabHash(tab, true);
  if (tab === "explore") bootExplore();
  if (tab === "suggest" && state.suggestRanked.length && !els.sugList.children.length) {
    renderAllSuggestions();
  }
}

function refreshSelectionOnCards() {
  for (const card of $$(".media-card", els.exploreGrid)) {
    const key = card.dataset.ref;
    if (key) syncCardSelection(card, key);
  }
}

function updateSelectionUI() {
  const n = state.selected.size;
  const label = n === 1 ? "1 referência" : `${n} referências`;
  if (els.selBadge) els.selBadge.textContent = n ? label : "";
  if (els.selChip) {
    els.selChip.textContent = n ? String(n) : "";
    els.selChip.hidden = !n;
    els.selChip.setAttribute("aria-label", n ? `${label} marcadas` : "");
  }
  if (els.dockSel) els.dockSel.hidden = !n;
  document.body.classList.toggle("has-dock-sel", n > 0);
  if (els.btnClearSel) els.btnClearSel.disabled = !n;
  updateDockChrome(state.tab);
}

function openConfirm({ title, desc, okLabel = "Confirmar" }) {
  return new Promise((resolve) => {
    confirmResolver = resolve;
    $("#confirmTitle", els.confirmModal).textContent = title;
    els.confirmDesc.textContent = desc;
    els.confirmOk.textContent = okLabel;
    els.confirmModal.hidden = false;
    document.body.classList.add("confirm-open");
    els.confirmCancel.focus();
  });
}

function closeConfirm(result) {
  els.confirmModal.hidden = true;
  document.body.classList.remove("confirm-open");
  if (confirmResolver) {
    confirmResolver(result);
    confirmResolver = null;
  }
}

async function askClearSelections() {
  const n = state.selected.size;
  if (!n) return;
  const desc =
    n === 1
      ? "A referência marcada neste dispositivo será removida. Você pode marcar de novo quando quiser."
      : `As ${n} referências marcadas neste dispositivo serão removidas. Você pode marcar de novo quando quiser.`;
  const ok = await openConfirm({
    title: "Limpar referências?",
    desc,
    okLabel: "Limpar tudo",
  });
  if (!ok) return;
  clearAllSelections();
  refreshSelectionOnCards();
  state.suggestRanked = [];
  if (els.sugList) els.sugList.innerHTML = "";
  if (els.status) {
    els.status.className = "status-line";
    els.status.textContent = "";
    els.status.hidden = true;
  }
  if (els.suggestEmpty) els.suggestEmpty.hidden = false;
  updateSelectionUI();
}

function cardPosterHtml(poster_path) {
  if (poster_path) {
    return `<img src="${posterUrl(poster_path)}" alt="" loading="lazy" />`;
  }
  return `<div class="poster-empty skeleton"></div>`;
}

function selectionHint(selected) {
  return selected ? "✓ Referência marcada" : "Toque para marcar";
}

function cardFooterHtml(selected) {
  return `
    <div class="card-foot">
      <span class="sel-hint">${selectionHint(selected)}</span>
      <button type="button" class="btn-detail" data-action="detail">Ver detalhes</button>
    </div>`;
}

function syncCardSelection(card, key) {
  const on = state.selected.has(key);
  card.classList.toggle("is-selected", on);
  card.setAttribute("aria-pressed", on ? "true" : "false");
  const hint = card.querySelector(".sel-hint");
  if (hint) hint.textContent = selectionHint(on);
  const ribbon = card.querySelector(".sel-ribbon");
  if (ribbon) ribbon.hidden = !on;
}

function applyCardSelection(card, key) {
  toggleSelected(key);
  syncCardSelection(card, key);
  updateSelectionUI();
}

function wireMediaCard(card, selectionKey, onDetail) {
  card.dataset.bound = "1";
  card.setAttribute("role", "button");
  card.setAttribute("tabindex", "0");
  card.setAttribute("aria-pressed", state.selected.has(selectionKey) ? "true" : "false");
  const activate = (e) => {
    if (e.target.closest("[data-action='detail']")) {
      e.preventDefault();
      e.stopPropagation();
      onDetail();
      return;
    }
    applyCardSelection(card, selectionKey);
  };
  card.addEventListener("click", activate);
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (e.target.closest("[data-action='detail']")) onDetail();
      else applyCardSelection(card, selectionKey);
    }
  });
}

function renderBrowseCard(item) {
  const sel = state.selected.has(item.refKey);
  const typeLabel = item.media === "tv" ? "Série" : "Filme";
  const typeClass = item.media === "tv" ? "series" : "movie";
  const card = document.createElement("article");
  card.className = `media-card${sel ? " is-selected" : ""}`;
  card.dataset.ref = item.refKey;
  card.innerHTML = `
    <div class="media-poster-wrap">
      <div class="media-poster">${cardPosterHtml(item.poster_path)}</div>
      <span class="sel-ribbon" ${sel ? "" : "hidden"} aria-hidden="true">✓</span>
    </div>
    <div class="media-info">
      <h3 class="media-title">${escapeHtml(item.title)}</h3>
      <p class="media-meta">
        <span class="tag tag-${typeClass}">${typeLabel}</span>
        ${item.year ? `<span>${item.year}</span>` : ""}
        <span>★ ${(item.vote || 0).toFixed(1)}</span>
      </p>
      ${cardFooterHtml(sel)}
    </div>`;
  wireMediaCard(card, item.refKey, () => openTmdbDetail(item.media, item.id, item.title, item.poster_path));
  return card;
}

async function appendExplore() {
  if (state.browse.loading) return;
  try {
    const batch = await fetchBrowsePage();
    if (!batch.length && state.browse.items.length === 0) {
      const q = state.browse.query.trim();
      els.exploreStats.textContent = q
        ? `Nada encontrado para “${q}”.`
        : "Nenhum resultado. Tente outro filtro.";
      els.exploreSentinel.hidden = true;
      return;
    }
    const frag = document.createDocumentFragment();
    batch.forEach((item) => frag.appendChild(renderBrowseCard(item)));
    els.exploreGrid.appendChild(frag);
    const total = state.browse.items.length;
    const q = state.browse.query.trim();
    els.exploreStats.textContent = q
      ? `“${q}” · ${total} resultado${total === 1 ? "" : "s"}`
      : `Catálogo · ${total} títulos`;
    els.exploreSentinel.hidden = state.browse.done;
    maybeLoadMoreExplore();
  } catch (err) {
    els.exploreStats.textContent = err.message;
    els.exploreSentinel.hidden = true;
  }
}

function refreshExploreFilters() {
  const opts = genreOptionsForBrowse();
  const cur = state.browse.genre;
  els.browseGenre.innerHTML = `<option value="">Todos os gêneros</option>${opts
    .map((g) => `<option value="${g.id}"${String(g.id) === cur ? " selected" : ""}>${escapeHtml(g.name)}</option>`)
    .join("")}`;
}

function maybeLoadMoreExplore() {
  if (state.tab !== "explore" || state.browse.done || state.browse.loading) return;
  requestAnimationFrame(() => {
    if (sentinelInView(els.exploreSentinel)) appendExplore();
  });
}

async function reloadExplore() {
  resetBrowse();
  els.exploreGrid.innerHTML = "";
  els.exploreSentinel.hidden = false;
  await appendExplore();
}

function bootExplore() {
  refreshExploreFilters();
  syncBrowseMode();
  if (!exploreBooted && state.apiKey) {
    exploreBooted = true;
    reloadExplore();
  } else if (!state.apiKey) {
    els.exploreStats.textContent = "Salve a API key do TMDB para carregar filmes e séries.";
  } else if (!els.exploreGrid.children.length) {
    reloadExplore();
  }
}

async function openTmdbDetail(media, id, title, previewPoster = null) {
  await paintDetailStaged(media, id, title, previewPoster, []);
}

async function paintDetailStaged(media, id, title, previewPoster, extraRowsFn) {
  openSheetSkeleton(title, previewPoster);
  try {
    await fetchDetailStaged(media, id, (d, stage) => {
      const extra = typeof extraRowsFn === "function" ? extraRowsFn(d) : extraRowsFn || [];
      paintSheet(d, extra, { mediaPending: stage === "core" });
    });
  } catch (err) {
    paintSheet({
      title,
      overview: err.message,
      poster_path: previewPoster,
      genres: [],
      rows: [],
      media,
      tmdb_url: null,
      imdb_url: null,
    });
  }
}

function openSuggestDetail(entry) {
  openSheetSkeleton(entry.title, entry.poster_path);
  if (entry.enriched && entry.rows && entry.cast) {
    paintSheet({
      title: entry.title,
      overview: entry.overview,
      poster_path: entry.poster_path,
      genres: entry.genres || [],
      cast: entry.cast,
      trailers: entry.trailers,
      backdrops: entry.backdrops,
      rows: [{ k: "Por quê", v: entry.reason || "—" }, ...(entry.rows || [])],
      tmdb_url: entry.tmdb_url,
      imdb_url: entry.imdb_url,
      media: entry.media,
    });
    return;
  }
  fetchDetailStaged(entry.media, entry.id, (d, stage) => {
    const rows = [{ k: "Por quê", v: entry.reason || "—" }, ...(d.rows || [])];
    if (stage === "full") {
      entry.enriched = true;
      Object.assign(entry, d);
    }
    paintSheet({ ...d, rows }, [], { mediaPending: stage === "core" });
  }).catch((e) =>
    paintSheet({ title: entry.title, overview: e.message, genres: [], rows: [], poster_path: entry.poster_path, media: entry.media }),
  );
}

function sheetHeroHtml(d) {
  if (d.hero_backdrop) {
    return `<div class="sheet-hero sheet-hero-backdrop" data-hero-mode="backdrop">
      <img src="${backdropUrl(d.hero_backdrop)}" alt="" decoding="async" fetchpriority="high" />
    </div>`;
  }
  if (d.poster_path) {
    return `<div class="sheet-hero sheet-hero-poster" data-hero-mode="poster">
      <img src="${posterUrl(d.poster_path, true)}" alt="" decoding="async" fetchpriority="high" />
    </div>`;
  }
  return `<div class="sheet-hero placeholder wide skeleton"></div>`;
}

function openSheetSkeleton(title, poster_path = null) {
  const opening = els.sheet.hidden;
  els.sheet.hidden = false;
  els.sheetBackdrop.hidden = false;
  els.sheetBackdrop.setAttribute("aria-hidden", "false");
  els.sheet.removeAttribute("aria-hidden");
  const hero = poster_path
    ? `<div class="sheet-hero sheet-hero-poster" data-hero-mode="poster">
        <img src="${posterUrl(poster_path, true)}" alt="" decoding="async" fetchpriority="high" />
      </div>`
    : `<div class="sheet-hero skeleton wide"></div>`;
  els.sheetBody.innerHTML = `
    ${hero}
    <div class="sheet-content">
      <h2 class="sheet-title">${escapeHtml(title)}</h2>
      <p class="sheet-loading">Carregando sinopse…</p>
    </div>`;
  document.body.classList.add("sheet-open");
  if (opening) {
    sheetHistoryPushed = true;
    const st = { ...(history.state || {}), nuvioSheet: 1, nuvioTab: state.tab };
    history.pushState(st, "", `${location.pathname}${location.search}#detalhe`);
  }
  requestAnimationFrame(() => els.sheetBack?.focus());
}

function youtubeEmbedSrc(key) {
  const params = new URLSearchParams({
    rel: "0",
    hl: "pt",
    modestbranding: "1",
    playsinline: "1",
  });
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}?${params}`;
}

function sheetTrailersHtml(trailers) {
  if (!trailers?.length) return "";
  const btns = trailers
    .map(
      (t, i) => `<button type="button" class="trailer-pick${i === 0 ? " is-active" : ""}" data-yt="${escapeHtml(t.key)}" data-idx="${i}">
        ▶ ${escapeHtml(t.name)}${t.lang ? ` <span class="lang">${escapeHtml(t.lang)}</span>` : ""}
      </button>`,
    )
    .join("");
  const first = trailers[0];
  const embed = youtubeEmbedSrc(first.key);
  return `
    <section class="sheet-section sheet-section-trailers">
      <h3 class="sheet-section-title">Trailers e vídeos</h3>
      <p class="sheet-section-sub">Toque no play do vídeo quando quiser — não inicia sozinho.</p>
      <div class="trailer-picks" role="tablist">${btns}</div>
      <div class="trailer-player">
        <iframe
          id="sheetTrailerFrame"
          title="Trailer"
          src="${escapeHtml(embed)}"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowfullscreen
          referrerpolicy="strict-origin-when-cross-origin"
        ></iframe>
      </div>
    </section>`;
}

function sheetGalleryHtml(backdrops) {
  if (!backdrops?.length) return "";
  const imgs = backdrops
    .map(
      (p) => `<button type="button" class="gallery-shot" data-src="${escapeHtml(backdropUrl(p))}">
        <img src="${backdropUrl(p)}" alt="" loading="lazy" />
      </button>`,
    )
    .join("");
  return `
    <section class="sheet-section">
      <h3 class="sheet-section-title">Galeria</h3>
      <div class="sheet-gallery">${imgs}</div>
    </section>`;
}

function sheetCastHtml(cast) {
  if (!cast?.length) return "";
  const people = cast
    .map((c) => {
      const photo = c.profile_path
        ? `<img src="${profileUrl(c.profile_path)}" alt="" loading="lazy" />`
        : `<span class="cast-placeholder" aria-hidden="true">${escapeHtml((c.name || "?").slice(0, 1))}</span>`;
      return `<figure class="cast-card">
        <div class="cast-photo">${photo}</div>
        <figcaption>
          <span class="cast-name">${escapeHtml(c.name)}</span>
          ${c.character ? `<span class="cast-role">${escapeHtml(c.character)}</span>` : ""}
        </figcaption>
      </figure>`;
    })
    .join("");
  return `
    <section class="sheet-section">
      <h3 class="sheet-section-title">Elenco</h3>
      <div class="cast-grid">${people}</div>
    </section>`;
}

function bindSheetMedia() {
  els.sheetBody.querySelectorAll(".trailer-pick").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.sheetBody.querySelectorAll(".trailer-pick").forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      const frame = $("#sheetTrailerFrame", els.sheetBody);
      const key = btn.dataset.yt;
      if (frame && key) frame.src = youtubeEmbedSrc(key);
    });
  });

  const heroWrap = $(".sheet-hero", els.sheetBody);
  const heroImg = heroWrap?.querySelector("img");
  els.sheetBody.querySelectorAll(".gallery-shot").forEach((shot) => {
    shot.addEventListener("click", () => {
      if (!heroWrap || !heroImg || !shot.dataset.src) return;
      heroWrap.classList.remove("sheet-hero-poster");
      heroWrap.classList.add("sheet-hero-backdrop");
      heroWrap.dataset.heroMode = "backdrop";
      heroImg.src = shot.dataset.src;
    });
  });
}

function paintSheet(d, extraRows = [], { mediaPending = false } = {}) {
  const rows = [...extraRows, ...(d.rows || [])];
  const chips = (d.genres || []).map((g) => `<span class="tag">${escapeHtml(g)}</span>`).join("");
  const extLinks = [
    d.tmdb_url
      ? `<a class="ext-link" href="${d.tmdb_url}" target="_blank" rel="noopener noreferrer">Abrir no TMDB ↗</a>`
      : "",
    d.imdb_url
      ? `<a class="ext-link ext-imdb" href="${d.imdb_url}" target="_blank" rel="noopener noreferrer">Abrir no IMDb ↗</a>`
      : "",
  ].filter(Boolean);

  const mediaBlock = mediaPending
    ? `<p class="sheet-loading sheet-media-loading">Carregando trailers, galeria e elenco…</p>`
  : `${sheetTrailersHtml(d.trailers)}${sheetGalleryHtml(d.backdrops)}${sheetCastHtml(d.cast)}`;

  els.sheetBody.innerHTML = `
    ${sheetHeroHtml(d)}
    <div class="sheet-content">
      <p class="sheet-kind">${d.media === "tv" ? "Série" : "Filme"}</p>
      <h2 class="sheet-title" id="sheetTitle">${escapeHtml(d.title)}</h2>
      ${chips ? `<div class="sheet-chips">${chips}</div>` : ""}
      <p class="sheet-overview">${escapeHtml(d.overview || "Sinopse não disponível.")}</p>
      <div class="sheet-media-block">${mediaBlock}</div>
      <dl class="sheet-facts">
        ${rows.map((r) => `<div class="fact"><dt>${escapeHtml(r.k)}</dt><dd>${escapeHtml(r.v)}</dd></div>`).join("")}
      </dl>
      ${extLinks.length ? `<nav class="sheet-external" aria-label="Links externos">${extLinks.join("")}</nav>` : ""}
    </div>`;
  bindSheetMedia();
}

function closeSheet({ fromPopstate = false } = {}) {
  if (els.sheet.hidden) return;
  if (!fromPopstate && sheetHistoryPushed) {
    sheetHistoryPushed = false;
    history.back();
    return;
  }
  sheetHistoryPushed = false;
  const frame = $("#sheetTrailerFrame", els.sheetBody);
  if (frame) frame.src = "";
  els.sheet.hidden = true;
  els.sheetBackdrop.hidden = true;
  els.sheetBackdrop.setAttribute("aria-hidden", "true");
  els.sheet.setAttribute("aria-hidden", "true");
  document.body.classList.remove("sheet-open");
}

function renderSuggestCard(entry, index) {
  const el = document.createElement("article");
  el.className = "media-card sug-card";
  el.dataset.index = String(index);
  const typeLabel = entry.media === "tv" ? "Série" : "Filme";
  const typeClass = entry.media === "tv" ? "series" : "movie";
  const why = entry.reason || (entry.genres || []).slice(0, 2).join(" · ");
  const snippet = (entry.overview || "").trim();
  el.innerHTML = `
    <div class="media-poster-wrap">
      <div class="media-poster">${cardPosterHtml(entry.poster_path)}</div>
    </div>
    <div class="media-info">
      <h3 class="media-title">${escapeHtml(entry.title)}</h3>
      <p class="media-meta">
        <span class="tag tag-${typeClass}">${typeLabel}</span>
        ${entry.year ? `<span>${entry.year}</span>` : ""}
        <span>★ ${(entry.vote || 0).toFixed(1)}</span>
      </p>
      ${why ? `<p class="sug-why">${escapeHtml(why)}</p>` : ""}
      ${snippet ? `<p class="sug-snippet">${escapeHtml(snippet)}</p>` : ""}
      <div class="card-foot">
        <button type="button" class="btn-detail" data-action="detail">Ver ficha</button>
      </div>
    </div>`;
  const open = () => openSuggestDetail(entry);
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-action='detail']")) e.preventDefault();
    open();
  });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open();
    }
  });
  return el;
}

function setSuggestStatus(text, isErr = false) {
  els.status.className = isErr ? "status-line err" : "status-line";
  els.status.textContent = text || "";
  els.status.hidden = !text;
}

function syncSuggestEmpty() {
  if (!els.suggestEmpty) return;
  const loadingVisible = els.suggestLoading && !els.suggestLoading.hidden;
  els.suggestEmpty.hidden = els.sugList.children.length > 0 || loadingVisible;
}

function setSuggestLoadingStage(message, stepIdx = 0) {
  if (els.suggestLoading) els.suggestLoading.hidden = false;
  if (els.suggestLoadingStep) els.suggestLoadingStep.textContent = message;
  els.suggestLoadingSteps?.querySelectorAll("li").forEach((li) => {
    const n = Number(li.dataset.step);
    li.classList.toggle("is-done", n < stepIdx);
    li.classList.toggle("is-active", n === stepIdx);
  });
  if (els.suggestEmpty) els.suggestEmpty.hidden = true;
  setSuggestStatus("");
}

function hideSuggestLoading() {
  if (els.suggestLoading) els.suggestLoading.hidden = true;
  els.suggestLoadingSteps?.querySelectorAll("li").forEach((li) => {
    li.classList.remove("is-active");
    li.classList.add("is-done");
  });
}

function renderAllSuggestions() {
  els.sugList.innerHTML = "";
  const frag = document.createDocumentFragment();
  state.suggestRanked.forEach((entry, i) => frag.appendChild(renderSuggestCard(entry, i)));
  els.sugList.appendChild(frag);
  setSuggestStatus(`${state.suggestRanked.length} indicações do Gemini`);
  syncSuggestEmpty();
}

async function runSuggest() {
  if (!state.apiKey || !state.geminiApiKey) {
    setTab("suggest");
    setSuggestStatus(
      !state.apiKey
        ? "Salve a chave TMDB em Ajustes."
        : "Salve a chave Gemini em Ajustes.",
      true,
    );
    return;
  }
  els.btnSuggest.disabled = true;
  els.sugList.innerHTML = "";
  setTab("suggest");
  setSuggestLoadingStage("Preparando…", 0);
  try {
    await buildGeminiSuggestions((msg, step) => setSuggestLoadingStage(msg, step));
    hideSuggestLoading();
    renderAllSuggestions();
  } catch (err) {
    hideSuggestLoading();
    setSuggestStatus(err.message, true);
    syncSuggestEmpty();
  } finally {
    els.btnSuggest.disabled = false;
    updateDockChrome(state.tab);
  }
}

function dismissKeyboard(input) {
  input?.blur();
  const active = document.activeElement;
  if (active instanceof HTMLElement) active.blur();
}

function syncSearchClear(input, btn) {
  if (btn) btn.hidden = !input?.value;
}

function syncBrowseMode() {
  const q = state.browse.query.trim();
  if (els.browseDiscoverRow) els.browseDiscoverRow.hidden = q.length >= 2;
  syncSearchClear(els.browseSearch, els.browseSearchClear);
}

function applyBrowseSearch() {
  dismissKeyboard(els.browseSearch);
  const typed = els.browseSearch.value.trim();
  if (typed && typed.length < 2) {
    els.exploreStats.textContent = "Digite pelo menos 2 letras e toque na lupa.";
    return;
  }
  const q = typed;
  if (q === state.browse.query) {
    syncBrowseMode();
    return;
  }
  state.browse.query = q;
  syncBrowseMode();
  reloadExplore();
}

function clearBrowseSearch() {
  els.browseSearch.value = "";
  dismissKeyboard(els.browseSearch);
  if (!state.browse.query) {
    syncSearchClear(els.browseSearch, els.browseSearchClear);
    return;
  }
  state.browse.query = "";
  syncBrowseMode();
  reloadExplore();
}

function wireFilters() {
  els.browseTypePills.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-btype]");
    if (!btn) return;
    state.browse.type = btn.dataset.btype;
    state.browse.genre = "";
    $$("#browseTypePills .filter-pill").forEach((p) => p.classList.toggle("is-active", p === btn));
    refreshExploreFilters();
    reloadExplore();
  });

  els.browseGenre.addEventListener("change", () => {
    state.browse.genre = els.browseGenre.value;
    reloadExplore();
  });

  els.browseSort.addEventListener("change", () => {
    state.browse.sort = els.browseSort.value;
    reloadExplore();
  });

  els.browseSearchForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    applyBrowseSearch();
  });
  els.browseSearch.addEventListener("input", () => {
    syncSearchClear(els.browseSearch, els.browseSearchClear);
  });
  els.browseSearch.addEventListener("search", (e) => {
    e.preventDefault();
    applyBrowseSearch();
  });
  els.browseSearchClear?.addEventListener("click", () => clearBrowseSearch());

  els.tasteOpts.addEventListener("change", (e) => {
    const t = e.target;
    if (t.name === "onlySeries" && t.checked) {
      state.tasteOpts.onlySeries = true;
      state.tasteOpts.onlyMovies = false;
      $('input[name="onlyMovies"]', els.tasteOpts).checked = false;
    } else if (t.name === "onlyMovies" && t.checked) {
      state.tasteOpts.onlyMovies = true;
      state.tasteOpts.onlySeries = false;
      $('input[name="onlySeries"]', els.tasteOpts).checked = false;
    } else if (t.name in state.tasteOpts) {
      state.tasteOpts[t.name] = t.checked;
    }
  });
}

async function init() {
  applyKeyFromUrl();
  applyRuntimeConfig();
  const build = globalThis.__NUVIO_CONFIG__?.build;
  if (build && els.settingsFold) {
    const sum = $("summary", els.settingsFold);
    if (sum) sum.textContent = `Chaves de API · build ${build}`;
  }
  state.tab = tabFromHash();
  if (location.hash.replace(/^#/, "").toLowerCase() === "detalhe") {
    syncTabHash(state.tab, true);
  }
  syncCardLayout();
  document.addEventListener("click", (e) => {
    const mode = e.target.closest(".layout-btn")?.dataset.layout;
    if (mode) setCardLayout(mode);
  });

  els.btnClearSel?.addEventListener("click", () => askClearSelections());
  els.confirmCancel?.addEventListener("click", () => closeConfirm(false));
  els.confirmBackdrop?.addEventListener("click", () => closeConfirm(false));
  els.confirmOk?.addEventListener("click", () => closeConfirm(true));
  if (state.apiKey) els.apiKey.value = state.apiKey;
  if (state.geminiApiKey && els.geminiKey) els.geminiKey.value = state.geminiApiKey;
  if (els.keyHint) {
    els.keyHint.textContent = `${location.origin}${location.pathname}?key=TMDB&gemini=GEMINI`;
  }

  els.btnSaveKey.addEventListener("click", () => {
    state.apiKey = els.apiKey.value.trim();
    state.geminiApiKey = els.geminiKey?.value.trim() || "";
    if (state.apiKey) localStorage.setItem("tmdb_api_key", state.apiKey);
    if (state.geminiApiKey) localStorage.setItem("gemini_api_key", state.geminiApiKey);
    exploreBooted = false;
    if (state.tab === "explore") bootExplore();
  });

  els.tabs.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-tab]")?.dataset.tab;
    if (!tab || tab === state.tab) return;
    if (!els.sheet.hidden) {
      sheetHistoryPushed = false;
      closeSheet({ fromPopstate: true });
    }
    history.pushState(
      { nuvioTab: tab },
      "",
      location.pathname + location.search + hashForTab(tab),
    );
    setTab(tab, { syncHash: false });
  });

  window.addEventListener("popstate", () => {
    if (!els.sheet.hidden) {
      closeSheet({ fromPopstate: true });
      return;
    }
    setTab(tabFromHash(), { syncHash: false });
  });

  els.sheetClose.addEventListener("click", () => closeSheet());
  els.sheetBack?.addEventListener("click", () => closeSheet());
  els.sheetBackdrop.addEventListener("click", () => closeSheet());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!els.confirmModal.hidden) closeConfirm(false);
      else closeSheet();
    }
  });

  els.btnSuggest.addEventListener("click", runSuggest);

  setupInfiniteScroll(els.exploreSentinel, () => appendExplore());

  wireFilters();

  updateSelectionUI();
  setTab(state.tab);
}

init();