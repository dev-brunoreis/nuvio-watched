import {
  state,
  applyKeyFromUrl,
  applyRuntimeConfig,
  escapeHtml,
  posterUrl,
  backdropUrl,
  profileUrl,
  toggleSelected,
  removeSelected,
  clearAllSelections,
  getSelectedEntries,
  hydrateSelectedMeta,
  fetchDetailStaged,
  buildGeminiSuggestions,
  setupInfiniteScroll,
  sentinelInView,
  fetchBrowsePage,
  fetchSearchSuggestions,
  resetBrowse,
  genreOptionsForBrowse,
  saveTasteOpts,
  SUGGEST_COUNT_CHOICES,
  SUGGEST_PROVIDER_CHOICES,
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
  suggest: "Sugestões com IA (HF ou Gemini)",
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
  searchSuggest: $("#searchSuggest"),
  browseDiscoverRow: $("#browseDiscoverRow"),
  browseGenre: $("#browseGenre"),
  browseSort: $("#browseSort"),
  browseTypePills: $("#browseTypePills"),
  sugList: $("#sugList"),
  selBadge: $("#selBadge"),
  selBadgeText: $("#selBadgeText"),
  selChip: $("#selChip"),
  dockSel: $("#dockSel"),
  btnClearSel: $("#btnClearSel"),
  btnViewSel: $("#btnViewSel"),
  refsSheet: $("#refsSheet"),
  refsSheetBackdrop: $("#refsSheetBackdrop"),
  refsSheetBody: $("#refsSheetBody"),
  refsSheetClose: $("#refsSheetClose"),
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
  hfKey: $("#hfKey"),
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
  const badgeEl = els.selBadgeText || els.selBadge;
  if (badgeEl) badgeEl.textContent = n ? label : "";
  if (els.selBadge) els.selBadge.hidden = !n;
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

function closeRefsSheet() {
  if (!els.refsSheet || els.refsSheet.hidden) return;
  els.refsSheet.hidden = true;
  if (els.refsSheetBackdrop) {
    els.refsSheetBackdrop.hidden = true;
    els.refsSheetBackdrop.setAttribute("aria-hidden", "true");
  }
  els.refsSheet.setAttribute("aria-hidden", "true");
  document.body.classList.remove("refs-open");
}

async function openRefsSheet() {
  if (!els.refsSheet || !state.selected.size) return;
  els.refsSheet.hidden = false;
  if (els.refsSheetBackdrop) {
    els.refsSheetBackdrop.hidden = false;
    els.refsSheetBackdrop.setAttribute("aria-hidden", "false");
  }
  els.refsSheet.removeAttribute("aria-hidden");
  document.body.classList.add("refs-open");
  els.refsSheetBody.innerHTML = `<p class="sheet-loading">Carregando referências…</p>`;
  await hydrateSelectedMeta();
  paintRefsSheet();
  els.refsSheetClose?.focus();
}

function paintRefsSheet() {
  const entries = getSelectedEntries();
  if (!entries.length) {
    els.refsSheetBody.innerHTML = `<p class="refs-empty">Nenhuma referência marcada.</p>`;
    return;
  }
  const rows = entries
    .map((e) => {
      const typeLabel = e.media === "tv" ? "Série" : "Filme";
      const poster = e.poster_path
        ? `<img src="${posterUrl(e.poster_path)}" alt="" loading="lazy" />`
        : `<div class="poster-empty skeleton"></div>`;
      return `<li class="refs-row" data-ref="${escapeHtml(e.key)}">
        <div class="refs-poster">${poster}</div>
        <div class="refs-info">
          <span class="refs-title">${escapeHtml(e.title)}</span>
          <span class="refs-meta tag">${escapeHtml(typeLabel)}</span>
        </div>
        <button type="button" class="btn ghost refs-remove" data-ref="${escapeHtml(e.key)}" aria-label="Remover ${escapeHtml(e.title)}">Remover</button>
      </li>`;
    })
    .join("");
  els.refsSheetBody.innerHTML = `
    <p class="refs-lead">${entries.length === 1 ? "1 título" : `${entries.length} títulos`} usados para sugerir. Toque em Remover para tirar da lista.</p>
    <ul class="refs-list">${rows}</ul>`;
  els.refsSheetBody.querySelectorAll(".refs-remove").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.ref;
      if (!key) return;
      removeSelected(key);
      refreshSelectionOnCards();
      updateSelectionUI();
      if (!state.selected.size) closeRefsSheet();
      else paintRefsSheet();
    });
  });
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

function applyCardSelection(card, key, meta = null) {
  toggleSelected(key, meta);
  syncCardSelection(card, key);
  updateSelectionUI();
}

function wireMediaCard(card, selectionKey, onDetail, itemMeta = null) {
  card.dataset.bound = "1";
  card.setAttribute("role", "button");
  card.setAttribute("tabindex", "0");
  card.setAttribute("aria-pressed", state.selected.has(selectionKey) ? "true" : "false");
  const meta = () => itemMeta || metaForKey(selectionKey);
  const activate = (e) => {
    if (e.target.closest("[data-action='detail']")) {
      e.preventDefault();
      e.stopPropagation();
      onDetail();
      return;
    }
    applyCardSelection(card, selectionKey, meta());
  };
  card.addEventListener("click", activate);
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (e.target.closest("[data-action='detail']")) onDetail();
      else applyCardSelection(card, selectionKey, meta());
    }
  });
}

function metaForKey(key) {
  const ref = key?.match(/^tmdb:(tv|movie):(\d+)$/);
  if (!ref) return null;
  const card = document.querySelector(`.media-card[data-ref="${CSS.escape(key)}"]`);
  if (!card) return { media: ref[1], title: "", poster_path: null };
  const title = card.querySelector(".media-title")?.textContent || "";
  const poster_path = card.dataset.poster || null;
  return {
    media: ref[1],
    title,
    poster_path,
  };
}

function renderBrowseCard(item) {
  const sel = state.selected.has(item.refKey);
  const typeLabel = item.media === "tv" ? "Série" : "Filme";
  const typeClass = item.media === "tv" ? "series" : "movie";
  const card = document.createElement("article");
  card.className = `media-card${sel ? " is-selected" : ""}`;
  card.dataset.ref = item.refKey;
  if (item.poster_path) card.dataset.poster = item.poster_path;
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
  wireMediaCard(
    card,
    item.refKey,
    () => openTmdbDetail(item.media, item.id, item.title, item.poster_path),
    { title: item.title, poster_path: item.poster_path, media: item.media },
  );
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

function trailerEmbedSrc(trailer) {
  if (trailer?.site === "vimeo") {
    return `https://player.vimeo.com/video/${encodeURIComponent(trailer.key)}?title=0&byline=0&portrait=0`;
  }
  return youtubeEmbedSrc(trailer.key);
}

function sheetTrailersHtml(trailers) {
  if (!trailers?.length) return "";
  const btns = trailers
    .map(
      (t, i) => `<button type="button" class="trailer-pick${i === 0 ? " is-active" : ""}" data-video-key="${escapeHtml(t.key)}" data-video-site="${escapeHtml(t.site || "youtube")}" data-idx="${i}">
        ▶ ${escapeHtml(t.name)}${t.lang ? ` <span class="lang">${escapeHtml(t.lang)}</span>` : ""}
      </button>`,
    )
    .join("");
  const first = trailers[0];
  const embed = trailerEmbedSrc(first);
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
      const key = btn.dataset.videoKey;
      const site = btn.dataset.videoSite || "youtube";
      if (frame && key) frame.src = trailerEmbedSrc({ key, site });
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
  if (els.suggestLoading) {
    els.suggestLoading.hidden = true;
    els.suggestLoading.classList.remove("is-compact");
  }
  els.suggestLoadingSteps?.querySelectorAll("li").forEach((li) => {
    li.classList.remove("is-active");
    li.classList.add("is-done");
  });
}

function appendSuggestCard(entry, index) {
  if (els.sugList.querySelector(`[data-index="${index}"]`)) return;
  const card = renderSuggestCard(entry, index);
  const siblings = [...els.sugList.children];
  const before = siblings.find((el) => Number(el.dataset.index) > index);
  if (before) els.sugList.insertBefore(card, before);
  else els.sugList.appendChild(card);
  syncSuggestEmpty();
}

function renderAllSuggestions() {
  els.sugList.innerHTML = "";
  const frag = document.createDocumentFragment();
  state.suggestRanked.forEach((entry, i) => frag.appendChild(renderSuggestCard(entry, i)));
  els.sugList.appendChild(frag);
  setSuggestStatus(`${state.suggestRanked.length} indicações do Gemini`);
  syncSuggestEmpty();
}

function setSuggestLoadingCompact(on) {
  els.suggestLoading?.classList.toggle("is-compact", on);
}

async function runSuggest() {
  const provider = state.tasteOpts.suggestProvider || "auto";
  const hasGemini = !!state.geminiApiKey;
  const hasHf = !!state.hfApiKey;
  const llmOk =
    provider === "gemini" ? hasGemini : provider === "huggingface" ? hasHf : hasGemini || hasHf;

  if (!state.apiKey || !llmOk) {
    setTab("suggest");
    setSuggestStatus(
      !state.apiKey
        ? "Salve a chave TMDB em Ajustes."
        : provider === "huggingface"
          ? "Salve o token Hugging Face em Ajustes."
          : provider === "gemini"
            ? "Salve a chave Gemini em Ajustes."
            : "Salve Gemini e/ou token Hugging Face em Ajustes.",
      true,
    );
    return;
  }
  els.btnSuggest.disabled = true;
  els.sugList.innerHTML = "";
  state.suggestRanked = [];
  setTab("suggest");
  setSuggestLoadingStage("Preparando…", 0);
  setSuggestLoadingCompact(false);
  let progressive = false;
  try {
    await buildGeminiSuggestions((msg, step, extra = {}) => {
      setSuggestLoadingStage(msg, step);
      if (extra.item) {
        if (!progressive) {
          progressive = true;
          setSuggestLoadingCompact(true);
        }
        appendSuggestCard(extra.item, extra.index);
        const t = extra.total || state.suggestRanked.length;
        const d = extra.done ?? state.suggestRanked.length;
        setSuggestStatus(`${state.suggestRanked.length} prontas · buscando ${d}/${t} no TMDB…`);
      }
    });
    hideSuggestLoading();
    if (!progressive) renderAllSuggestions();
    else setSuggestStatus(`${state.suggestRanked.length} indicações do Gemini`);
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

let searchSuggestGen = 0;
let searchSuggestTimer = null;
let searchSuggestItems = [];
let searchSuggestActive = -1;

function hideSearchSuggest() {
  if (!els.searchSuggest) return;
  els.searchSuggest.hidden = true;
  els.searchSuggest.innerHTML = "";
  els.browseSearch?.setAttribute("aria-expanded", "false");
  searchSuggestItems = [];
  searchSuggestActive = -1;
}

function paintSearchSuggest(items) {
  if (!els.searchSuggest) return;
  searchSuggestItems = items;
  if (!items.length) {
    hideSearchSuggest();
    return;
  }
  els.searchSuggest.innerHTML = items
    .map((item, i) => {
      const typeLabel = item.media === "tv" ? "Série" : "Filme";
      const typeClass = item.media === "tv" ? "series" : "movie";
      const thumb = item.poster_path
        ? `<img src="${posterUrl(item.poster_path)}" alt="" width="34" height="51" loading="lazy" />`
        : `<span class="search-suggest-ph" aria-hidden="true">${escapeHtml(typeLabel.slice(0, 1))}</span>`;
      const year = item.year ? `<span class="search-suggest-year">${item.year}</span>` : "";
      return `<li role="presentation">
        <button type="button" class="search-suggest-item" role="option" id="searchSuggest-opt-${i}" data-idx="${i}">
          <span class="search-suggest-thumb">${thumb}</span>
          <span class="search-suggest-text">
            <span class="search-suggest-title">${escapeHtml(item.title)}</span>
            <span class="search-suggest-meta">
              <span class="tag tag-${typeClass}">${typeLabel}</span>${year}
            </span>
          </span>
        </button>
      </li>`;
    })
    .join("");
  els.searchSuggest.hidden = false;
  els.browseSearch?.setAttribute("aria-expanded", "true");
  searchSuggestActive = -1;
  els.searchSuggest.querySelectorAll(".search-suggest-item").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => pickSearchSuggestion(Number(btn.dataset.idx)));
  });
}

function setSearchSuggestActive(idx) {
  if (!els.searchSuggest) return;
  const max = searchSuggestItems.length - 1;
  if (max < 0) return;
  searchSuggestActive = Math.max(0, Math.min(idx, max));
  els.searchSuggest.querySelectorAll(".search-suggest-item").forEach((btn, i) => {
    const on = i === searchSuggestActive;
    btn.classList.toggle("is-active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  const activeBtn = els.searchSuggest.querySelector(`#searchSuggest-opt-${searchSuggestActive}`);
  activeBtn?.scrollIntoView({ block: "nearest" });
  els.browseSearch?.setAttribute("aria-activedescendant", activeBtn?.id || "");
}

function pickSearchSuggestion(idx) {
  const item = searchSuggestItems[idx];
  if (!item) return;
  els.browseSearch.value = item.title;
  syncSearchClear(els.browseSearch, els.browseSearchClear);
  hideSearchSuggest();
  applyBrowseSearch({ force: true });
}

async function refreshSearchSuggest() {
  const typed = els.browseSearch?.value.trim() || "";
  if (typed.length < 2 || !state.apiKey) {
    hideSearchSuggest();
    return;
  }
  const gen = (searchSuggestGen += 1);
  try {
    const items = await fetchSearchSuggestions(typed);
    if (gen !== searchSuggestGen) return;
    paintSearchSuggest(items);
  } catch {
    if (gen === searchSuggestGen) hideSearchSuggest();
  }
}

function scheduleSearchSuggest() {
  clearTimeout(searchSuggestTimer);
  searchSuggestTimer = setTimeout(() => {
    refreshSearchSuggest();
  }, 280);
}

function applyBrowseSearch({ force = false } = {}) {
  hideSearchSuggest();
  dismissKeyboard(els.browseSearch);
  const typed = els.browseSearch.value.trim();
  if (typed && typed.length < 2) {
    els.exploreStats.textContent = "Digite pelo menos 2 letras e toque na lupa.";
    return;
  }
  const q = typed;
  if (!force && q === state.browse.query) {
    syncBrowseMode();
    return;
  }
  state.browse.query = q;
  syncBrowseMode();
  reloadExplore();
}

function clearBrowseSearch() {
  hideSearchSuggest();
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
    scheduleSearchSuggest();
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
    const len = els.browseSearch.value.trim().length;
    if (len < 2) hideSearchSuggest();
    else scheduleSearchSuggest();
  });
  els.browseSearch.addEventListener("focus", () => {
    const len = els.browseSearch.value.trim().length;
    if (len >= 2 && state.apiKey) scheduleSearchSuggest();
  });
  els.browseSearch.addEventListener("blur", () => {
    setTimeout(() => hideSearchSuggest(), 160);
  });
  els.browseSearch.addEventListener("keydown", (e) => {
    if (!els.searchSuggest || els.searchSuggest.hidden) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSearchSuggestActive(searchSuggestActive + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSearchSuggestActive(searchSuggestActive <= 0 ? 0 : searchSuggestActive - 1);
    } else if (e.key === "Enter" && searchSuggestActive >= 0) {
      e.preventDefault();
      pickSearchSuggestion(searchSuggestActive);
    } else if (e.key === "Escape") {
      hideSearchSuggest();
    }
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
    } else if (t.name === "suggestCount") {
      const n = Number(t.value);
      state.tasteOpts.suggestCount = SUGGEST_COUNT_CHOICES.includes(n) ? n : 20;
    } else if (t.name === "suggestProvider") {
      const v = String(t.value);
      state.tasteOpts.suggestProvider = SUGGEST_PROVIDER_CHOICES.includes(v) ? v : "auto";
    } else if (t.name in state.tasteOpts) {
      state.tasteOpts[t.name] = t.checked;
    }
    saveTasteOpts();
  });
}

function syncTasteOptsUi() {
  if (!els.tasteOpts) return;
  const o = state.tasteOpts;
  const prefer = $('input[name="preferRecent"]', els.tasteOpts);
  const avoid = $('input[name="avoidBlockbuster"]', els.tasteOpts);
  const onlySeries = $('input[name="onlySeries"]', els.tasteOpts);
  const onlyMovies = $('input[name="onlyMovies"]', els.tasteOpts);
  const countSel = $('select[name="suggestCount"]', els.tasteOpts);
  const providerSel = $('select[name="suggestProvider"]', els.tasteOpts);
  if (prefer) prefer.checked = o.preferRecent;
  if (avoid) avoid.checked = o.avoidBlockbuster;
  if (onlySeries) onlySeries.checked = o.onlySeries;
  if (onlyMovies) onlyMovies.checked = o.onlyMovies;
  if (countSel) countSel.value = String(o.suggestCount || 20);
  if (providerSel) providerSel.value = o.suggestProvider || "auto";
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
  els.btnViewSel?.addEventListener("click", () => openRefsSheet());
  els.selChip?.addEventListener("click", () => openRefsSheet());
  els.selBadge?.addEventListener("click", () => openRefsSheet());
  els.refsSheetClose?.addEventListener("click", () => closeRefsSheet());
  els.refsSheetBackdrop?.addEventListener("click", () => closeRefsSheet());
  els.confirmCancel?.addEventListener("click", () => closeConfirm(false));
  els.confirmBackdrop?.addEventListener("click", () => closeConfirm(false));
  els.confirmOk?.addEventListener("click", () => closeConfirm(true));
  if (state.apiKey) els.apiKey.value = state.apiKey;
  if (state.geminiApiKey && els.geminiKey) els.geminiKey.value = state.geminiApiKey;
  if (state.hfApiKey && els.hfKey) els.hfKey.value = state.hfApiKey;
  if (els.keyHint) {
    els.keyHint.textContent = `${location.origin}${location.pathname}?key=TMDB&gemini=GEMINI&hf=HF_TOKEN`;
  }

  els.btnSaveKey.addEventListener("click", () => {
    state.apiKey = els.apiKey.value.trim();
    state.geminiApiKey = els.geminiKey?.value.trim() || "";
    state.hfApiKey = els.hfKey?.value.trim() || "";
    if (state.apiKey) localStorage.setItem("tmdb_api_key", state.apiKey);
    if (state.geminiApiKey) localStorage.setItem("gemini_api_key", state.geminiApiKey);
    if (state.hfApiKey) localStorage.setItem("nuvio_hf_api_key", state.hfApiKey);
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
      else if (els.refsSheet && !els.refsSheet.hidden) closeRefsSheet();
      else closeSheet();
    }
  });

  els.btnSuggest.addEventListener("click", runSuggest);

  setupInfiniteScroll(els.exploreSentinel, () => appendExplore());

  wireFilters();
  syncTasteOptsUi();

  updateSelectionUI();
  setTab(state.tab);
}

init();