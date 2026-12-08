// Logique de index.html : connexion, tableau de bord, éditeurs.
import { isConfigured } from "./firebase.js";
import {
  watchAuth, signInWithGoogle, signInWithEmail, signUpWithEmail, resetPassword, authErrorMessage,
  MIN_PASSWORD_LENGTH, logout,
} from "./auth.js";
import {
  watchLinks, linkStatus, isCodeAvailable, createLink, updateLink, duplicateLink,
  bulkUpdate, deleteLinks, fetchClicks, fetchRecentClicks,
} from "./links.js";
import { watchFolders, saveFolders, newFolder, folderTree, MAX_FOLDERS, MAX_DEPTH } from "./folders.js";
import { watchBios, newBio, saveBio, deleteBio, checkSlug, suggestSlug } from "./bios.js";
import { renderBioHtml, THEME_PRESETS, DEFAULT_THEME } from "./bio-render.js";
import { createQrDesigner } from "./qr-designer.js";
import { renderQrSvg } from "./qr-render.js";
import { aggregate, dailyChartSvg, breakdownHtml, recentListHtml, detailsHtml } from "./stats.js";
import { printWifiCard } from "./wifi.js";
import { QR_TYPES, QR_TYPE_KEYS, ITEM_TYPES, TYPE_LABEL, TYPE_ICONS, searchText, parseCoords } from "./qrtypes.js";
import { watchQrCodes, saveQrCode, duplicateQrCode, bulkUpdateQrCodes, deleteQrCodes } from "./qrcodes.js";
import { COLLECT_KEYS, COLLECT_LABELS, normalizeCollect, collectEnabled } from "./collect.js";
import {
  escapeHtml, normalizeUrl, hostOf, shortUrl, qrUrl, bioUrl, siteBase, randomCode, toast, copyText,
  debounce, relativeTime, formatDate, formatDateTime, toDate, toLocalInput, downloadBlob,
  imageFileToDataUrl, CODE_PATTERN, RESERVED_CODES, randomId, bioEmbedUrl, slugify, SLUG_PATTERN,
} from "./utils.js";

// L'application ne doit jamais s'afficher dans le cadre d'un autre site (anti-clickjacking),
// en complément de l'en-tête X-Frame-Options de firebase.json (absent sur GitHub Pages).
if (window.top !== window.self) {
  document.documentElement.style.display = "none";
  try { window.top.location = window.self.location.href; } catch { /* cadre d'un autre domaine */ }
}

// ---------------------------------------------------------------- état
const state = {
  user: null,
  links: [],          // liens courts (et liens vers une page de liens)
  qrs: [],            // QR codes statiques : Wi-Fi, contact, événement, e-mail, SMS, position
  folders: [],
  bios: [],
  view: "links",
  folder: "all",      // all | none | id de dossier
  tag: null,
  search: "",
  type: "all",        // all | url | bio | wifi | vcard | event | email | sms | geo
  status: "all",
  sort: "recent",
  selected: new Set(),
  loaded: { links: false, qrs: false },
  collapsed: loadCollapsed(), // dossiers repliés dans la barre latérale (mémorisé sur l'appareil)
};
// Glisser-déposer (liens vers dossiers, dossiers dans dossiers) : voir la fin du fichier
const dnd = { pending: null, active: false, kind: null, ids: [], ghost: null, targetId: null, lastX: 0, lastY: 0,
  expandTimer: 0, expandId: null, openedSidebar: false, scrollDir: 0, raf: 0, justDropped: false };
// Arborescence des dossiers, recalculée à chaque changement de state.folders
let tree = folderTree([]);
function setFolders(list) {
  state.folders = list;
  tree = folderTree(list);
}

function loadCollapsed() {
  try { return new Set(JSON.parse(localStorage.getItem("urlhub.collapsed") || "[]")); } catch { return new Set(); }
}
function saveCollapsed() {
  try { localStorage.setItem("urlhub.collapsed", JSON.stringify([...state.collapsed])); } catch { /* stockage indisponible */ }
}
let unsubs = [];

// La liste « Liens » réunit liens courts et QR codes statiques. Chaque élément porte :
//  key  : identifiant unique dans la liste (code court, ou « qr:id ») ;
//  kind : "link" ou "qr" ;
//  type : url | bio | wifi | vcard | event | email | sms | geo.
const allItems = () => [...state.links, ...state.qrs];
const itemByKey = (key) => (key.startsWith("qr:") ? state.qrs.find((q) => q.key === key) : state.links.find((l) => l.code === key));

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const DEVICE_LABELS = { mobile: "Mobile", tablette: "Tablette", ordinateur: "Ordinateur", inconnu: "Inconnu" };
const SOURCE_LABELS = { link: "Clics sur le lien", qr: "Scans du QR code" };
const COLLECT_SHORT = { device: "appareil", geo: "localisation", ip: "IP tronquée", gps: "position précise" };

const ic = (d, extra = "") => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const ICONS = {
  copy: ic('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>'),
  qr: ic('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>'),
  chart: ic('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  edit: ic('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>'),
  dup: ic('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  trash: ic('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  lock: ic('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  stop: ic('<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.01"/>'),
  clock: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  cap: ic('<path d="M4 12h16M12 4v16"/><circle cx="12" cy="12" r="9"/>'),
  open: ic('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  page: ic('<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
  up: ic('<path d="M6 15l6-6 6 6"/>'),
  down: ic('<path d="M6 9l6 6 6-6"/>'),
  x: ic('<path d="M6 6l12 12M18 6L6 18"/>'),
  chev: ic('<path d="M9 6l6 6-6 6"/>'),
  folderPlus: ic('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>'),
  grip: ic('<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>', 'fill="currentColor"'),
  link: ic('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
};

const displayHost = () => siteBase().replace(/^https?:\/\//, "");

// ---------------------------------------------------------------- démarrage
function showOnly(id) {
  ["boot", "login", "app"].forEach((x) => { $("#" + x).hidden = x !== id; });
}

// ---- Accueil : schéma d'aiguillage (QR code → une destination parmi trois)
let sbTimer = null;
function drawHeroQr() {
  const host = $("#sb-qr");
  if (!host) return;
  if (!host.childElementCount) {
    try {
      const out = renderQrSvg(shortUrl("xK4p9a"), {
        dotStyle: "rounded", eyeFrame: "rounded", eyeBall: "rounded", fg: "#17183b", eyeColor: "#2b2fd1", margin: 0,
      }).svg;
      const parsed = new DOMParser().parseFromString(out, "image/svg+xml").documentElement;
      host.setAttribute("viewBox", parsed.getAttribute("viewBox") || "0 0 100 100");
      host.innerHTML = parsed.innerHTML;
    } catch { /* librairie QR pas encore chargée : nouvel essai plus tard */ setTimeout(drawHeroQr, 400); return; }
  }
  startSwitchboard();
}

function startSwitchboard() {
  const routes = $$("#sb .sb-route");
  if (!routes.length || sbTimer) return;
  const select = (i) => routes.forEach((r) => r.setAttribute("aria-pressed", String(Number(r.dataset.i) === i)));
  let current = 1;
  const stop = () => { clearInterval(sbTimer); sbTimer = -1; };
  routes.forEach((r) => {
    const pick = () => { stop(); current = Number(r.dataset.i); select(current); };
    r.addEventListener("click", pick);
    r.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
  });
  // Un seul mouvement automatique, qui s'arrête dès que la personne prend la main
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { sbTimer = -1; return; }
  sbTimer = setInterval(() => {
    if ($("#login").hidden) return;
    current = (current + 1) % routes.length;
    select(current);
  }, 2600);
}

if (!isConfigured) {
  showOnly("login");
  $("#login-error").textContent = "Configuration Firebase manquante : complétez js/firebase-config.js.";
  $("#btn-login").disabled = true;
  $("#ef-submit").disabled = true;
  drawHeroQr();
} else {
  watchAuth((user) => {
    if (user) startApp(user);
    else stopApp();
  });
}

$("#btn-login-top").addEventListener("click", () => $("#btn-login").click());
$("#btn-login").addEventListener("click", async () => {
  $("#login-error").textContent = "";
  $("#login-info").textContent = "";
  try {
    await signInWithGoogle();
  } catch (err) {
    $("#login-error").textContent = authErrorMessage(err);
  }
});

// ---- Connexion par e-mail + mot de passe (connexion, création de compte, mot de passe oublié)
let emailMode = "signin";
function setEmailMode(mode) {
  emailMode = mode;
  $("#login-error").textContent = "";
  $("#login-info").textContent = "";
  $("#ef-name-wrap").hidden = mode !== "signup";
  $("#ef-pass-wrap").hidden = mode === "reset";
  $("#ef-pass").setAttribute("autocomplete", mode === "signup" ? "new-password" : "current-password");
  $("#ef-pass").placeholder = mode === "signup" ? `Mot de passe (${MIN_PASSWORD_LENGTH} caractères min.)` : "Mot de passe";
  $("#ef-submit").textContent = { signin: "Se connecter", signup: "Créer mon compte", reset: "Recevoir un lien de réinitialisation" }[mode];
  $("#ef-to-reset").hidden = mode !== "signin";
  $("#ef-to-signup").hidden = mode === "signup";
  $("#ef-to-signin").hidden = mode === "signin";
}
$$("[data-ef-mode]").forEach((b) => b.addEventListener("click", () => {
  setEmailMode(b.dataset.efMode);
  $("#ef-email").focus();
}));
$("#email-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#login-error").textContent = "";
  $("#login-info").textContent = "";
  const email = $("#ef-email").value.trim();
  const pass = $("#ef-pass").value;
  if (!email) { $("#login-error").textContent = "Saisissez votre adresse e-mail."; return; }
  if (emailMode !== "reset" && !pass) { $("#login-error").textContent = "Saisissez votre mot de passe."; return; }
  const btn = $("#ef-submit");
  btn.disabled = true;
  try {
    if (emailMode === "signin") await signInWithEmail(email, pass);
    else if (emailMode === "signup") {
      await signUpWithEmail(email, pass, $("#ef-name").value);
      toast("Compte créé. Un e-mail de vérification vous a été envoyé.");
    } else {
      await resetPassword(email);
      $("#login-info").textContent = "Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d’être envoyé.";
    }
    $("#ef-pass").value = "";
  } catch (err) {
    if (emailMode === "reset" && err.code === "auth/user-not-found") {
      $("#login-info").textContent = "Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d’être envoyé.";
    } else {
      $("#login-error").textContent = authErrorMessage(err);
    }
  } finally {
    btn.disabled = false;
  }
});

function stopApp() {
  unsubs.forEach((u) => u());
  unsubs = [];
  state.user = null;
  state.links = [];
  state.qrs = [];
  state.selected.clear();
  forgetQrSecrets();
  showOnly("login");
  drawHeroQr();
}

function onDataError(err) {
  console.error(err);
  if (err.code === "permission-denied") toast("Accès refusé par Firestore : déployez firestore.rules.", "error");
  else if (err.code === "failed-precondition") toast("Index Firestore manquant : déployez firestore.indexes.json.", "error");
  else toast("Erreur de synchronisation : " + (err.message || err.code), "error");
}

function startApp(user) {
  state.user = user;
  showOnly("app");
  const photo = $("#user-photo");
  if (user.photoURL) {
    photo.src = user.photoURL;
    photo.hidden = false;
    $("#user-initial").textContent = "";
  } else {
    photo.hidden = true;
    $("#user-initial").textContent = (user.displayName || user.email || "?").charAt(0).toUpperCase();
  }
  $("#user-name").textContent = user.displayName || user.email || "";
  unsubs.forEach((u) => u());
  unsubs = [
    watchLinks(user.uid, (list) => {
      state.links = list.map((l) => ({ ...l, key: l.code, kind: "link", type: l.mode === "bio" ? "bio" : "url" }));
      state.loaded.links = true;
      pruneSelection();
      renderAll();
    }, onDataError),
    watchQrCodes(user.uid, (list) => {
      state.qrs = list.map((q) => ({ ...q, key: "qr:" + q.id, kind: "qr" }));
      state.loaded.qrs = true;
      pruneSelection();
      renderAll();
    }, onDataError),
    watchFolders(user.uid, (folders) => {
      setFolders(folders);
      if (!["all", "none"].includes(state.folder) && !folders.some((f) => f.id === state.folder)) state.folder = "all";
      renderAll();
    }, onDataError),
    watchBios(user.uid, (bios) => {
      state.bios = bios.sort((a, b) => (toDate(b.updatedAt)?.getTime() || 0) - (toDate(a.updatedAt)?.getTime() || 0));
      renderAll();
    }, onDataError),
  ];
  renderAll();
}

function pruneSelection() {
  for (const k of [...state.selected]) if (!itemByKey(k)) state.selected.delete(k);
}

function renderAll() {
  if (!state.user) return;
  renderSidebar();
  renderLinks();
  renderBios();
}

// ---------------------------------------------------------------- navigation
function setView(view) {
  state.view = view;
  $$(".nav-item").forEach((b) => b.toggleAttribute("aria-current", b.dataset.view === view));
  ["links", "bios", "stats"].forEach((v) => { $("#view-" + v).hidden = v !== view; });
  if (view === "stats") loadGlobalStats();
  closeSidebar();
  $("#main").scrollTo?.(0, 0);
}

$$(".nav-item").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));

function openSidebar() {
  $("#sidebar").classList.add("open");
  $("#sidebar-backdrop").hidden = false;
  $("#btn-menu").setAttribute("aria-expanded", "true");
  $("#btn-folders")?.setAttribute("aria-expanded", "true");
}
function closeSidebar() {
  $("#sidebar").classList.remove("open");
  $("#sidebar-backdrop").hidden = true;
  $("#btn-menu").setAttribute("aria-expanded", "false");
  $("#btn-folders")?.setAttribute("aria-expanded", "false");
}
$("#btn-menu").addEventListener("click", () => ($("#sidebar").classList.contains("open") ? closeSidebar() : openSidebar()));
// Onglet « Dossiers » de la barre du bas (mobile) : ouvre la même barre latérale
$("#btn-folders")?.addEventListener("click", () => ($("#sidebar").classList.contains("open") ? closeSidebar() : openSidebar()));
$("#sidebar-backdrop").addEventListener("click", closeSidebar);

// Menu utilisateur
$("#btn-user").addEventListener("click", (e) => {
  e.stopPropagation();
  const m = $("#user-menu");
  m.hidden = !m.hidden;
  $("#btn-user").setAttribute("aria-expanded", String(!m.hidden));
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".user")) {
    $("#user-menu").hidden = true;
    $("#btn-user").setAttribute("aria-expanded", "false");
  }
});
$("#btn-logout").addEventListener("click", () => logout());

// ---------------------------------------------------------------- boîte de dialogue générique
function ask({ title, text = "", input = null, ok = "Valider", danger = false, parent = null }) {
  const dlg = $("#ask-dialog");
  $("#ask-title").textContent = title;
  $("#ask-text").textContent = text;
  $("#ask-text").hidden = !text;
  const field = $("#ask-field");
  field.innerHTML = "";
  let control = null;
  if (input) {
    if (input.type === "select") {
      control = document.createElement("select");
      for (const [v, label] of input.options) {
        const o = document.createElement("option");
        o.value = v;
        o.textContent = label;
        control.appendChild(o);
      }
    } else {
      control = document.createElement("input");
      control.type = input.type || "text";
      if (input.min != null) control.min = input.min;
      if (input.maxlength) control.maxLength = input.maxlength;
    }
    control.value = input.value ?? "";
    control.placeholder = input.placeholder || "";
    control.className = "ask-input";
    field.appendChild(control);
    if (input.hint) {
      const h = document.createElement("p");
      h.className = "hint";
      h.textContent = input.hint;
      field.appendChild(h);
    }
  }
  // Choix du dossier parent (création ou déplacement d'un dossier)
  let parentSel = null;
  if (parent) {
    const wrap = document.createElement("label");
    wrap.className = "field ask-parent";
    wrap.textContent = parent.label || "Dans le dossier";
    parentSel = document.createElement("select");
    parentSel.innerHTML = folderOptionsHtml({ rootLabel: "Aucun (premier niveau)", exclude: parent.exclude, needHeight: parent.needHeight || 1 });
    parentSel.value = parent.value || "";
    if (parentSel.selectedOptions[0]?.disabled) parentSel.value = "";
    wrap.appendChild(parentSel);
    field.appendChild(wrap);
  }
  const okBtn = $("#ask-ok");
  okBtn.textContent = ok;
  okBtn.classList.toggle("btn-danger", danger);
  okBtn.classList.toggle("btn-primary", !danger);

  return new Promise((resolve) => {
    const ac = new AbortController();
    const finish = (v) => {
      ac.abort();
      if (dlg.open) dlg.close();
      resolve(v);
    };
    $("#ask-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const v = control ? control.value : true;
      finish(parentSel ? { value: v, parent: parentSel.value || null } : v);
    }, { signal: ac.signal });
    $("#ask-cancel").addEventListener("click", () => finish(null), { signal: ac.signal });
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(null); }, { signal: ac.signal });
    dlg.showModal();
    (control || okBtn).focus();
    if (control && control.select) control.select();
  });
}

// ---------------------------------------------------------------- dossiers et sous-dossiers
/** Options d'un <select> de dossiers, indentées selon l'arborescence. */
function folderOptionsHtml({ rootLabel = null, rootValue = "", exclude = null, needHeight = 0 } = {}) {
  const banned = new Set(exclude ? [exclude, ...tree.descendants(exclude).map((f) => f.id)] : []);
  const out = rootLabel != null ? [`<option value="${escapeHtml(rootValue)}">${escapeHtml(rootLabel)}</option>`] : [];
  for (const { folder: f, depth } of tree.flat()) {
    if (banned.has(f.id)) continue;
    // needHeight : nombre de niveaux à loger sous ce dossier (1 pour un nouveau sous-dossier)
    const tooDeep = needHeight && depth + needHeight > MAX_DEPTH - 1;
    out.push(`<option value="${escapeHtml(f.id)}"${tooDeep ? " disabled" : ""}>${"\u2003".repeat(depth)}${escapeHtml(f.name)}</option>`);
  }
  return out.join("");
}

/** Dossier + tous ses sous-dossiers. */
function folderScope(id) {
  return new Set([id, ...tree.descendants(id).map((f) => f.id)]);
}

function expandTo(id) {
  let changed = false;
  for (const a of tree.ancestors(id)) if (state.collapsed.delete(a.id)) changed = true;
  if (changed) saveCollapsed();
}

function goFolder(id) {
  state.folder = id;
  state.selected.clear();
  if (tree.byId.has(id)) expandTo(id);
  setView("links");
  renderAll();
}

/** Peut-on placer un dossier (avec sa descendance) sous `parentId` ? Renvoie un message d'erreur ou "". */
function placementError(folderId, parentId) {
  if (!parentId) return "";
  if (folderId && folderScope(folderId).has(parentId)) return "Un dossier ne peut pas être rangé dans lui-même ni dans un de ses sous-dossiers.";
  const height = folderId ? tree.height(folderId) : 1;
  if (tree.depth(parentId) + height > MAX_DEPTH - 1) return `Les dossiers sont limités à ${MAX_DEPTH} niveaux.`;
  return "";
}

async function createFolder(name, parentId = null) {
  if (state.folders.length >= MAX_FOLDERS) { toast(`Vous avez atteint la limite de ${MAX_FOLDERS} dossiers.`, "error"); return null; }
  const err = placementError(null, parentId);
  if (err) { toast(err, "error"); return null; }
  const parent = parentId ? tree.byId.get(parentId) : null;
  const f = newFolder(name, tree.children(null).length, parent);
  const next = [...state.folders, f];
  try {
    await saveFolders(state.user.uid, next);
    setFolders(next); // sans attendre l'aller-retour Firestore : le dossier est utilisable tout de suite
    if (parentId) { state.collapsed.delete(parentId); expandTo(parentId); saveCollapsed(); }
    renderAll();
    return f;
  } catch (e) {
    toast(e.message, "error");
    return null;
  }
}

async function moveFolder(id, parentId) {
  const f = tree.byId.get(id);
  if (!f || (tree.parentOf(id) || null) === (parentId || null)) return false;
  const err = placementError(id, parentId);
  if (err) { toast(err, "error"); return false; }
  const next = state.folders.map((x) => (x.id === id ? { ...x, parentId: parentId || null } : x));
  try {
    await saveFolders(state.user.uid, next);
    setFolders(next);
    if (parentId) { state.collapsed.delete(parentId); expandTo(parentId); saveCollapsed(); }
    renderAll();
    toast(parentId ? `« ${f.name} » rangé dans « ${tree.path(parentId)} ».` : `« ${f.name} » placé au premier niveau.`);
    return true;
  } catch (e) {
    toast(e.message, "error");
    return false;
  }
}

/** Demande le nom (et l'emplacement) d'un nouveau dossier. */
async function promptNewFolder(parentId = null) {
  if (state.folders.length >= MAX_FOLDERS) { toast(`Vous avez atteint la limite de ${MAX_FOLDERS} dossiers.`, "error"); return null; }
  const r = await ask({
    title: "Nouveau dossier",
    input: { placeholder: "Ex. Salon 2026", maxlength: 60 },
    parent: { value: parentId, label: "Dans le dossier", needHeight: 1 },
    ok: "Créer le dossier",
  });
  if (!r || !r.value.trim()) return null;
  const f = await createFolder(r.value, r.parent);
  if (f) toast(r.parent ? `Sous-dossier créé dans « ${tree.path(r.parent)} ».` : "Dossier créé.");
  return f;
}

// ---------------------------------------------------------------- barre latérale
function renderSidebar() {
  const items = allItems();
  const counts = { all: items.length, none: 0 };
  for (const l of items) {
    const fid = l.folderId && tree.byId.has(l.folderId) ? l.folderId : null;
    if (!fid) { counts.none++; continue; }
    // Le nombre affiché d'un dossier inclut ses sous-dossiers
    for (let x = fid; x; x = tree.parentOf(x)) counts[x] = (counts[x] || 0) + 1;
  }
  $("#count-all").textContent = items.length || "";
  $("#count-bios").textContent = state.bios.length || "";

  const current = (id) => (state.folder === id && state.view === "links" ? 'aria-current="true"' : "");
  const fixed = (id, name, color, count) => `
    <li class="folder-li" style="--depth:0">
      <span class="ftoggle" aria-hidden="true"></span>
      <button type="button" class="folder-item" data-folder="${id}" data-drop="${id}" ${current(id)}>
        <span class="dot" style="${color ? `background:${color}` : ""}"></span>
        <span class="fname">${escapeHtml(name)}</span>
        <span class="count">${count || ""}</span>
      </button>
    </li>`;
  const node = ({ folder: f, depth }) => {
    const kids = tree.children(f.id).length;
    const collapsed = kids && state.collapsed.has(f.id);
    const id = escapeHtml(f.id), name = escapeHtml(f.name);
    return `
    <li class="folder-li" style="--depth:${depth}">
      ${kids
        ? `<button type="button" class="ftoggle" data-ftoggle="${id}" aria-expanded="${!collapsed}" aria-label="${collapsed ? "Déplier" : "Replier"} ${name}">${ICONS.chev}</button>`
        : `<span class="ftoggle" aria-hidden="true"></span>`}
      <button type="button" class="folder-item" data-folder="${id}" data-drop="${id}" data-drag-folder="${id}" ${current(f.id)} title="${escapeHtml(tree.path(f.id))}">
        <span class="dot" style="background:${escapeHtml(f.color)}"></span>
        <span class="fname">${name}</span>
        <span class="count">${counts[f.id] || ""}</span>
      </button>
      <span class="folder-tools">
        ${depth < MAX_DEPTH - 1 ? `<button type="button" class="icon-btn xs" data-fsub="${id}" aria-label="Nouveau sous-dossier dans ${name}" title="Nouveau sous-dossier">${ICONS.folderPlus}</button>` : ""}
        <button type="button" class="icon-btn xs" data-fedit="${id}" aria-label="Renommer ou déplacer ${name}" title="Renommer ou déplacer">${ICONS.edit}</button>
        <button type="button" class="icon-btn xs" data-fdelete="${id}" aria-label="Supprimer ${name}" title="Supprimer">${ICONS.trash}</button>
      </span>
    </li>`;
  };
  $("#folder-list").innerHTML =
    fixed("all", "Tout", "", counts.all) +
    fixed("none", "Sans dossier", "transparent", counts.none) +
    tree.flat((f) => state.collapsed.has(f.id)).map(node).join("");

  const tagCounts = {};
  items.forEach((l) => l.tags.forEach((t) => { tagCounts[t] = (tagCounts[t] || 0) + 1; }));
  const tags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  $("#tag-list").innerHTML = tags.length
    ? tags.map(([t, n]) => `<button type="button" class="chip" data-tag="${escapeHtml(t)}" aria-pressed="${state.tag === t}">#${escapeHtml(t)} <span class="count">${n}</span></button>`).join("")
    : `<p class="muted small">Ajoutez des tags à vos liens et QR codes pour les filtrer ici.</p>`;

  // Options de dossiers dans les sélecteurs (arborescence indentée)
  const folderOptions = folderOptionsHtml();
  $("#bulk-folder").innerHTML = `<option value="">Déplacer vers…</option><option value="__none">Sans dossier</option>${folderOptions}`;
  const ldFolder = $("#ld-folder");
  const cur = ldFolder.value;
  ldFolder.innerHTML = `<option value="">Aucun</option>${folderOptions}`;
  ldFolder.value = tree.byId.has(cur) ? cur : "";
  const qdFolder = $("#qd-folder");
  const qcur = qdFolder.value;
  qdFolder.innerHTML = `<option value="">Aucun</option>${folderOptions}`;
  qdFolder.value = tree.byId.has(qcur) ? qcur : "";

  if (dnd.active) requestAnimationFrame(() => dragMove(dnd.lastX, dnd.lastY));
}

$("#folder-list").addEventListener("click", async (e) => {
  if (dnd.justDropped) return;
  const tog = e.target.closest("[data-ftoggle]");
  if (tog) {
    const id = tog.dataset.ftoggle;
    if (state.collapsed.has(id)) state.collapsed.delete(id);
    else state.collapsed.add(id);
    saveCollapsed();
    renderSidebar();
    $(`[data-ftoggle="${CSS.escape(id)}"]`)?.focus();
    return;
  }
  const sel = e.target.closest("[data-folder]");
  if (sel) { goFolder(sel.dataset.folder); return; }

  const sub = e.target.closest("[data-fsub]");
  if (sub) { await promptNewFolder(sub.dataset.fsub); return; }

  const ed = e.target.closest("[data-fedit]");
  if (ed) {
    const f = tree.byId.get(ed.dataset.fedit);
    if (!f) return;
    const r = await ask({
      title: "Modifier le dossier",
      input: { value: f.name, maxlength: 60 },
      parent: { value: tree.parentOf(f.id), label: "Ranger dans", exclude: f.id, needHeight: tree.height(f.id) },
      ok: "Enregistrer",
    });
    if (!r || !r.value.trim()) return;
    const parentId = r.parent || null;
    const err = placementError(f.id, parentId);
    if (err) { toast(err, "error"); return; }
    const next = state.folders.map((x) => (x.id === f.id ? { ...x, name: r.value.trim().slice(0, 60), parentId } : x));
    try {
      await saveFolders(state.user.uid, next);
      setFolders(next);
      if (parentId) expandTo(f.id);
      renderAll();
      toast("Dossier modifié.");
    } catch (err2) {
      toast(err2.message, "error");
    }
    return;
  }

  const del = e.target.closest("[data-fdelete]");
  if (del) {
    const f = tree.byId.get(del.dataset.fdelete);
    if (!f) return;
    const parentId = tree.parentOf(f.id);
    const pname = parentId ? tree.byId.get(parentId).name : "";
    const inside = allItems().filter((l) => l.folderId === f.id);
    const kids = tree.children(f.id);
    const lines = [];
    if (inside.length) lines.push(`${inside.length} élément(s) passent dans « ${parentId ? pname : "Sans dossier"} »`);
    if (kids.length) lines.push(`${kids.length} sous-dossier(s) ${parentId ? `remontent dans « ${pname} »` : "remontent au premier niveau"}`);
    const ok = await ask({
      title: `Supprimer « ${f.name} » ?`,
      text: lines.length ? `Ses ${lines.join(", ses ")}. Aucun lien ni QR code n’est supprimé.` : "Le dossier est vide.",
      ok: "Supprimer le dossier", danger: true,
    });
    if (!ok) return;
    try {
      if (inside.length) await bulkMeta(inside, { folderId: parentId });
      const next = state.folders
        .filter((x) => x.id !== f.id)
        .map((x) => (tree.parentOf(x.id) === f.id ? { ...x, parentId } : x));
      await saveFolders(state.user.uid, next);
      if (state.folder === f.id) state.folder = parentId || "all";
      setFolders(next);
      renderAll();
      toast("Dossier supprimé.");
    } catch (err) {
      toast(err.message, "error");
    }
  }
});

$("#btn-add-folder").addEventListener("click", async () => {
  const parent = tree.byId.has(state.folder) ? state.folder : null;
  const f = await promptNewFolder(parent);
  if (f) goFolder(f.id);
});

// Fil d'Ariane et sous-dossiers au-dessus de la liste
document.addEventListener("click", async (e) => {
  if (dnd.justDropped) return;
  const nav = e.target.closest("#crumbs [data-folder], #subfolders [data-folder]");
  if (nav) { goFolder(nav.dataset.folder); return; }
  const add = e.target.closest("[data-new-sub]");
  if (add) await promptNewFolder(add.dataset.newSub || null);
});

$("#tag-list").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tag]");
  if (!b) return;
  state.tag = state.tag === b.dataset.tag ? null : b.dataset.tag;
  state.selected.clear();
  setView("links");
  renderAll();
});

// ---------------------------------------------------------------- liste des liens et QR codes
function folderOf(l) {
  return state.folders.find((f) => f.id === l.folderId) || null;
}

/** Résumé d'une ligne du contenu d'un QR code statique. */
function qrSummary(q) {
  return QR_TYPES[q.type]?.summary(q.data) || "";
}
function itemName(it) {
  if (it.kind === "qr") return it.title || QR_TYPES[it.type].defaultTitle(it.data) || TYPE_LABEL[it.type];
  return it.title || hostOf(it.destination) || it.code;
}

/** Texte cherché : nom, code, destination, notes, tags… et le contenu des QR codes (jamais une clé Wi-Fi). */
function haystack(it) {
  if (it.kind === "qr") {
    return [it.title, it.notes, TYPE_LABEL[it.type], qrSummary(it), searchText(it.type, it.data), ...it.tags].join(" ");
  }
  const bio = it.bioId ? state.bios.find((b) => b.id === it.bioId) : null;
  return [it.code, shortUrl(it.code), it.title, it.destination, it.notes, bio?.title || "", bio?.slug || "", TYPE_LABEL[it.type], ...it.tags].join(" ");
}
const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Éléments visibles. `withType: false` ignore le filtre par type (pour compter chaque type). */
function visibleItems({ withType = true } = {}) {
  let list = allItems();
  if (state.folder === "none") list = list.filter((l) => !folderOf(l));
  else if (state.folder !== "all") {
    const scope = folderScope(state.folder);
    list = list.filter((l) => scope.has(l.folderId));
  }
  if (state.tag) list = list.filter((l) => l.tags.includes(state.tag));
  // Les QR codes statiques n'ont pas d'état : ils comptent comme « actifs »
  if (state.status !== "all") list = list.filter((l) => (l.kind === "qr" ? "on" : linkStatus(l).key) === state.status);
  const words = fold(state.search).split(/\s+/).filter(Boolean);
  if (words.length) list = list.filter((l) => { const h = fold(haystack(l)); return words.every((w) => h.includes(w)); });
  if (withType && state.type !== "all") list = list.filter((l) => l.type === state.type);
  const time = (v) => toDate(v)?.getTime() || 0;
  const uses = (l) => (l.kind === "qr" ? -1 : l.clickCount + l.scanCount);
  const sorters = {
    recent: (a, b) => time(b.createdAt) - time(a.createdAt),
    clicks: (a, b) => uses(b) - uses(a),
    last: (a, b) => time(b.lastClickAt) - time(a.lastClickAt),
    name: (a, b) => itemName(a).localeCompare(itemName(b), "fr"),
  };
  return [...list].sort(sorters[state.sort]);
}

function destinationLabel(l) {
  if (l.mode === "bio") {
    const bio = state.bios.find((b) => b.id === l.bioId);
    return { text: bio ? `Page de liens : ${bio.title}` : "Page de liens supprimée", href: bio ? bioUrl(bio) : "" };
  }
  return { text: l.destination, href: l.destination };
}

function metaLine(l) {
  const folder = folderOf(l);
  return `
      <p class="lr-meta">
        ${folder && folder.id !== state.folder ? `<span class="folder-pill" title="${escapeHtml(tree.path(folder.id))}"><span class="dot" style="background:${escapeHtml(folder.color)}"></span>${escapeHtml(tree.path(folder.id, " / "))}</span>` : ""}
        ${l.tags.map((t) => `<button type="button" class="tag" data-filter-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`).join("")}
        <span class="muted">Créé ${relativeTime(l.createdAt)}</span>
      </p>`;
}

const typePill = (type) => `<span class="type-pill type-${type}">${TYPE_ICONS[type]}${escapeHtml(TYPE_LABEL[type])}</span>`;

function linkRow(l) {
  const st = linkStatus(l);
  const dest = destinationLabel(l);
  const exp = toDate(l.expiresAt);
  const badges = [
    st.key !== "on" ? `<span class="badge badge-${st.key}">${st.label}</span>` : "",
    l.protected ? `<span class="badge" title="Protégé par mot de passe">${ICONS.lock}Mot de passe</span>` : "",
    l.interstitial ? `<span class="badge" title="Page intermédiaire">${ICONS.stop}Avertissement</span>` : "",
    exp && st.key !== "expired" ? `<span class="badge" title="Expire le ${formatDateTime(exp)}">${ICONS.clock}${formatDate(exp)}</span>` : "",
    l.maxClicks ? `<span class="badge" title="Limite d’utilisations">${ICONS.cap}${l.clickCount + l.scanCount}/${l.maxClicks}</span>` : "",
    collectEnabled(l.collect) ? `<span class="badge badge-data" title="Collecte détaillée avec consentement : ${escapeHtml(COLLECT_KEYS.filter((k) => l.collect[k]).map((k) => COLLECT_SHORT[k]).join(", "))}">${ICONS.chart}Données</span>` : "",
  ].join("");
  const checked = state.selected.has(l.key);
  return `
  <li class="link-row ${checked ? "is-selected" : ""} status-${st.key}" data-key="${escapeHtml(l.key)}">
    <label class="sel"><input type="checkbox" data-sel ${checked ? "checked" : ""} aria-label="Sélectionner ${escapeHtml(itemName(l))}"></label>
    <div class="lr-main">
      <div class="lr-top">
        ${typePill(l.type)}
        <button type="button" class="code-tag" data-act="copy" title="Copier le lien court">
          <span class="ct-host">${escapeHtml(displayHost())}/</span><span class="ct-code">${escapeHtml(l.code)}</span>${ICONS.copy}
        </button>
        ${badges}
      </div>
      <p class="lr-title">${escapeHtml(l.title || hostOf(l.destination) || "Sans nom")}</p>
      <p class="lr-dest">${l.mode === "bio" ? ICONS.page : ICONS.link}<span>${escapeHtml(dest.text || "")}</span></p>
      ${metaLine(l)}
    </div>
    <div class="lr-stats" title="Dernière utilisation : ${escapeHtml(relativeTime(l.lastClickAt))}">
      <span class="n n-link"><b>${l.clickCount}</b> clic${l.clickCount > 1 ? "s" : ""}</span>
      <span class="n n-qr"><b>${l.scanCount}</b> scan${l.scanCount > 1 ? "s" : ""}</span>
    </div>
    <div class="lr-actions">
      <span class="icon-btn grip" data-grip title="Glisser vers un dossier" aria-hidden="true">${ICONS.grip}</span>
      <button type="button" class="icon-btn" data-act="qr" aria-label="QR code" title="QR code">${ICONS.qr}</button>
      <button type="button" class="icon-btn" data-act="stats" aria-label="Statistiques" title="Statistiques">${ICONS.chart}</button>
      <button type="button" class="icon-btn" data-act="edit" aria-label="Modifier" title="Modifier">${ICONS.edit}</button>
      <button type="button" class="icon-btn" data-act="dup" aria-label="Dupliquer" title="Dupliquer">${ICONS.dup}</button>
      <button type="button" class="icon-btn danger" data-act="delete" aria-label="Supprimer" title="Supprimer">${ICONS.trash}</button>
    </div>
  </li>`;
}

function qrRow(q) {
  const checked = state.selected.has(q.key);
  const summary = qrSummary(q);
  const name = itemName(q);
  const needsKey = q.type === "wifi" && q.data.security !== "nopass";
  return `
  <li class="link-row qr-row ${checked ? "is-selected" : ""}" data-key="${escapeHtml(q.key)}">
    <label class="sel"><input type="checkbox" data-sel ${checked ? "checked" : ""} aria-label="Sélectionner ${escapeHtml(name)}"></label>
    <div class="lr-main">
      <div class="lr-top">
        ${typePill(q.type)}
        ${needsKey ? `<span class="badge" title="La clé n’est pas enregistrée : ressaisissez-la pour exporter">${ICONS.lock}Clé non enregistrée</span>` : ""}
      </div>
      <p class="lr-title">${escapeHtml(name)}</p>
      ${summary && summary !== name ? `<p class="lr-dest">${TYPE_ICONS[q.type]}<span>${escapeHtml(summary)}</span></p>` : ""}
      ${metaLine(q)}
    </div>
    <div class="lr-stats lr-static" title="Contenu encodé directement dans le QR code : pas de statistiques">
      <span class="muted">QR statique</span>
    </div>
    <div class="lr-actions">
      <span class="icon-btn grip" data-grip title="Glisser vers un dossier" aria-hidden="true">${ICONS.grip}</span>
      <button type="button" class="icon-btn" data-act="qr" aria-label="QR code" title="QR code">${ICONS.qr}</button>
      <button type="button" class="icon-btn" data-act="edit" aria-label="Modifier" title="Modifier">${ICONS.edit}</button>
      <button type="button" class="icon-btn" data-act="dup" aria-label="Dupliquer" title="Dupliquer">${ICONS.dup}</button>
      <button type="button" class="icon-btn danger" data-act="delete" aria-label="Supprimer" title="Supprimer">${ICONS.trash}</button>
    </div>
  </li>`;
}

function renderTypeFilter() {
  const base = visibleItems({ withType: false });
  const counts = {};
  base.forEach((l) => { counts[l.type] = (counts[l.type] || 0) + 1; });
  // Un type sans élément dans la vue courante reste visible s'il est sélectionné
  const types = ITEM_TYPES.filter(([k]) => counts[k] || state.type === k);
  $("#type-filter").innerHTML = types.length < 2 && state.type === "all" ? "" : [
    `<button type="button" class="chip" data-type="all" aria-pressed="${state.type === "all"}">Tous <span class="count">${base.length}</span></button>`,
    ...types.map(([k, many]) => `<button type="button" class="chip chip-type type-${k}" data-type="${k}" aria-pressed="${state.type === k}">${TYPE_ICONS[k]}${escapeHtml(many)} <span class="count">${counts[k] || 0}</span></button>`),
  ].join("");
}

function renderLinks() {
  const list = visibleItems();
  const folder = tree.byId.get(state.folder);
  $("#list-title").textContent = state.folder === "all" ? "Liens et QR codes" : state.folder === "none" ? "Sans dossier" : folder?.name || "Liens";

  // Fil d'Ariane (chaque étape est aussi une cible de dépôt)
  const crumbs = $("#crumbs");
  crumbs.hidden = !folder;
  crumbs.innerHTML = folder
    ? [`<button type="button" class="crumb" data-folder="all" data-drop="all">Tout</button>`,
      ...tree.ancestors(folder.id).map((a) => `<button type="button" class="crumb" data-folder="${escapeHtml(a.id)}" data-drop="${escapeHtml(a.id)}">${escapeHtml(a.name)}</button>`)]
      .join(`<span class="crumb-sep" aria-hidden="true">/</span>`)
    : "";

  // Sous-dossiers du dossier ouvert : navigation rapide et cibles de dépôt (pratique sur mobile)
  const subs = $("#subfolders");
  subs.hidden = !folder;
  if (folder) {
    const counts = {};
    for (const l of allItems()) if (l.folderId) for (let x = tree.byId.has(l.folderId) ? l.folderId : null; x; x = tree.parentOf(x)) counts[x] = (counts[x] || 0) + 1;
    subs.innerHTML = tree.children(folder.id).map((c) => `
      <button type="button" class="subfolder" data-folder="${escapeHtml(c.id)}" data-drop="${escapeHtml(c.id)}">
        <span class="dot" style="background:${escapeHtml(c.color)}"></span><span class="fname">${escapeHtml(c.name)}</span>${counts[c.id] ? `<span class="count">${counts[c.id]}</span>` : ""}
      </button>`).join("")
      + (tree.depth(folder.id) < MAX_DEPTH - 1
        ? `<button type="button" class="subfolder subfolder-add" data-new-sub="${escapeHtml(folder.id)}">${ICONS.folderPlus}<span>Nouveau sous-dossier</span></button>`
        : "");
  }

  renderTypeFilter();
  const filters = [];
  if (state.tag) filters.push(`<button type="button" class="chip" data-clear="tag" aria-pressed="true">#${escapeHtml(state.tag)} ${ICONS.x}</button>`);
  $("#active-filters").innerHTML = filters.join("");

  $("#link-list").innerHTML = list.map((it) => (it.kind === "qr" ? qrRow(it) : linkRow(it))).join("");
  const empty = $("#links-empty");
  empty.hidden = list.length > 0 || !(state.loaded.links && state.loaded.qrs);
  if (!list.length) {
    empty.innerHTML = allItems().length
      ? `<p>Aucun élément ne correspond à ${state.search ? `« ${escapeHtml(state.search)} »` : "ces filtres"}.</p><button type="button" class="btn" data-clear="all">Effacer les filtres</button>`
      : `<p><strong>Rien pour l’instant.</strong> Créez un lien court ou un QR code (Wi-Fi, contact, événement, e-mail, SMS, position) avec le bouton « Nouveau ».</p>`;
  }
  $(".select-row").hidden = !list.length;
  const visibleSelected = list.filter((l) => state.selected.has(l.key)).length;
  const all = $("#select-all");
  all.checked = list.length > 0 && visibleSelected === list.length;
  all.indeterminate = visibleSelected > 0 && visibleSelected < list.length;
  $("#select-label").textContent = state.selected.size ? `${state.selected.size} sélectionné(s)` : "Tout sélectionner";
  $("#bulk-bar").hidden = state.selected.size === 0;
  $("#bulk-count").textContent = `${state.selected.size} élément(s)`;
  // Activer, expirer, limiter… n'ont de sens que pour les liens courts
  const hasLinks = selectedItems().some((x) => x.kind === "link");
  $$("#bulk-bar [data-links-only]").forEach((b) => { b.hidden = !hasLinks; });
}

document.addEventListener("click", (e) => {
  const c = e.target.closest("[data-clear]");
  if (!c) return;
  const what = c.dataset.clear;
  if (what === "tag" || what === "all") state.tag = null;
  if (what === "all") {
    state.search = ""; $("#search").value = "";
    state.type = "all";
    state.status = "all"; $("#filter-status").value = "all";
    state.folder = "all";
  }
  renderAll();
});

$("#search").addEventListener("input", debounce((e) => {
  state.search = e.target.value;
  renderLinks();
}, 120));
$("#search").addEventListener("keydown", (e) => {
  if (e.key === "Escape" && e.target.value) { e.preventDefault(); e.target.value = ""; state.search = ""; renderLinks(); }
});
$("#type-filter").addEventListener("click", (e) => {
  const b = e.target.closest("[data-type]");
  if (!b) return;
  state.type = b.dataset.type === state.type ? "all" : b.dataset.type;
  state.selected.clear();
  renderLinks();
});
$("#filter-status").addEventListener("change", (e) => { state.status = e.target.value; renderLinks(); });
$("#sort").addEventListener("change", (e) => { state.sort = e.target.value; renderLinks(); });

$("#select-all").addEventListener("change", (e) => {
  const list = visibleItems();
  list.forEach((l) => (e.target.checked ? state.selected.add(l.key) : state.selected.delete(l.key)));
  renderLinks();
});

$("#link-list").addEventListener("change", (e) => {
  if (!e.target.matches("[data-sel]")) return;
  const key = e.target.closest("[data-key]").dataset.key;
  if (e.target.checked) state.selected.add(key);
  else state.selected.delete(key);
  renderLinks();
});

$("#link-list").addEventListener("click", async (e) => {
  const tagBtn = e.target.closest("[data-filter-tag]");
  if (tagBtn) {
    state.tag = tagBtn.dataset.filterTag;
    renderAll();
    return;
  }
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const it = itemByKey(btn.closest("[data-key]").dataset.key);
  if (!it) return;
  const act = btn.dataset.act;
  if (act === "dup") { await duplicate([it]); return; }
  if (act === "delete") { await removeItems([it]); return; }
  if (it.kind === "qr") {
    if (act === "qr" || act === "edit") openQrEditor(it, { focus: act === "qr" ? "design" : "content" });
    return;
  }
  switch (act) {
    case "copy":
      if (await copyText(shortUrl(it.code))) toast("Lien court copié.");
      break;
    case "qr": openLinkEditor(it, "qr"); break;
    case "stats": openLinkEditor(it, "stats"); break;
    case "edit": openLinkEditor(it, "link"); break;
  }
});

/** Dossier et tags, pour un mélange de liens courts et de QR codes. */
async function bulkMeta(items, patch) {
  const links = items.filter((x) => x.kind === "link");
  const qrs = items.filter((x) => x.kind === "qr");
  if (links.length) await bulkUpdate(links, patch);
  if (qrs.length) await bulkUpdateQrCodes(qrs, patch);
}

async function duplicate(list) {
  try {
    let protectedCount = 0;
    for (const it of list) {
      if (it.kind === "qr") { await duplicateQrCode(state.user.uid, it); continue; }
      const r = await duplicateLink(state.user.uid, it);
      if (r.wasProtected) protectedCount++;
    }
    toast(protectedCount
      ? `${list.length} copie(s) créée(s). Les copies de liens protégés sont désactivées : définissez leur mot de passe.`
      : `${list.length} copie(s) créée(s).`);
  } catch (err) {
    toast(err.message, "error");
  }
}

async function removeItems(list) {
  const links = list.filter((x) => x.kind === "link");
  const qrs = list.filter((x) => x.kind === "qr");
  const total = links.reduce((s, l) => s + l.clickCount + l.scanCount, 0);
  const parts = [];
  if (links.length) parts.push(`Le${links.length > 1 ? "s liens courts cesseront" : " lien court cessera"} de fonctionner, y compris dans les QR codes imprimés. ${total} clic(s) et scan(s) d’historique seront effacés. Pour suspendre un lien sans perdre ses statistiques, désactivez-le plutôt.`);
  if (qrs.length) parts.push(`Les QR codes statiques déjà imprimés continueront de fonctionner : seule leur fiche est supprimée d’URLHub.`);
  const one = list.length === 1;
  const ok = await ask({
    title: one ? `Supprimer « ${itemName(list[0])} » ?` : `Supprimer ${list.length} éléments ?`,
    text: parts.join(" "),
    ok: "Supprimer définitivement", danger: true,
  });
  if (!ok) return false;
  try {
    if (links.length) await deleteLinks(links);
    if (qrs.length) await deleteQrCodes(qrs);
    list.forEach((l) => state.selected.delete(l.key));
    toast(one ? "Élément supprimé." : `${list.length} éléments supprimés.`);
    return true;
  } catch (err) {
    toast(err.message, "error");
    return false;
  }
}

// ---------------------------------------------------------------- actions en lot
function selectedItems() {
  return allItems().filter((l) => state.selected.has(l.key));
}

$("#bulk-folder").addEventListener("change", async (e) => {
  const v = e.target.value;
  if (!v) return;
  const list = selectedItems();
  try {
    await bulkMeta(list, { folderId: v === "__none" ? null : v });
    toast(`${list.length} élément(s) déplacé(s).`);
  } catch (err) {
    toast(err.message, "error");
  }
  e.target.value = "";
});

$("#bulk-bar").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-bulk]");
  if (!b) return;
  const items = selectedItems();
  const list = items.filter((x) => x.kind === "link"); // liens courts uniquement
  if (!items.length) return;
  try {
    switch (b.dataset.bulk) {
      case "tag-add": {
        const t = await ask({ title: "Ajouter un tag", input: { placeholder: "ex. flyer", maxlength: 40 }, ok: "Ajouter" });
        if (t && t.trim()) { await bulkMeta(items, { addTag: t }); toast("Tag ajouté."); }
        break;
      }
      case "tag-remove": {
        const tags = [...new Set(items.flatMap((l) => l.tags))].sort();
        if (!tags.length) { toast("Aucun tag sur ces éléments."); break; }
        const t = await ask({ title: "Retirer un tag", input: { type: "select", options: tags.map((x) => [x, "#" + x]) }, ok: "Retirer" });
        if (t) { await bulkMeta(items, { removeTag: t }); toast("Tag retiré."); }
        break;
      }
      case "enable": await bulkUpdate(list, { active: true }); toast(`${list.length} lien(s) activé(s).`); break;
      case "disable": await bulkUpdate(list, { active: false }); toast(`${list.length} lien(s) désactivé(s).`); break;
      case "expire": {
        const v = await ask({
          title: "Date d’expiration", text: list.length < items.length ? "S’applique aux liens courts de la sélection." : "",
          input: { type: "datetime-local", hint: "Laissez vide pour retirer l’expiration." }, ok: "Appliquer",
        });
        if (v === null) break;
        await bulkUpdate(list, { expiresAt: v ? new Date(v) : null });
        toast(v ? "Expiration appliquée." : "Expiration retirée.");
        break;
      }
      case "limit": {
        const v = await ask({
          title: "Nombre maximum d’utilisations", text: list.length < items.length ? "S’applique aux liens courts de la sélection." : "",
          input: { type: "number", min: 1, hint: "Laissez vide pour retirer la limite." }, ok: "Appliquer",
        });
        if (v === null) break;
        const n = v ? Math.floor(Number(v)) : null;
        if (v && !(n >= 1)) { toast("Saisissez un nombre supérieur ou égal à 1.", "error"); break; }
        await bulkUpdate(list, { maxClicks: n });
        toast(n ? "Limite appliquée." : "Limite retirée.");
        break;
      }
      case "duplicate": await duplicate(items); break;
      case "reset": {
        const ok = await ask({
          title: "Remettre les compteurs à zéro ?",
          text: "Les compteurs de clics et de scans des liens courts repartent de 0. L’historique détaillé est conservé.",
          ok: "Remettre à zéro", danger: true,
        });
        if (ok) { await bulkUpdate(list, { resetCounters: true }); toast("Compteurs remis à zéro."); }
        break;
      }
      case "csv": exportCsv(items); break;
      case "delete": await removeItems(items); break;
    }
  } catch (err) {
    toast(err.message, "error");
  }
});

function exportCsv(list) {
  const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Type", "Code", "Lien court", "Nom", "Destination ou contenu", "Dossier", "Tags", "Clics", "Scans", "État", "Expiration", "Limite", "Créé le"];
  const rows = list.map((l) => {
    const common = [folderOf(l) ? tree.path(folderOf(l).id, " / ") : "", l.tags.join(", ")];
    if (l.kind === "qr") {
      // Le résumé n'inclut jamais la clé Wi-Fi
      return [TYPE_LABEL[l.type], "", "", itemName(l), qrSummary(l), ...common, "", "", "QR statique", "", "", formatDateTime(l.createdAt)];
    }
    return [
      TYPE_LABEL[l.type], l.code, shortUrl(l.code), l.title, destinationLabel(l).text, ...common,
      l.clickCount, l.scanCount, linkStatus(l).label, l.expiresAt ? formatDateTime(l.expiresAt) : "", l.maxClicks || "",
      formatDateTime(l.createdAt),
    ];
  });
  const csv = "﻿" + [head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n");
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `urlhub-${new Date().toISOString().slice(0, 10)}.csv`);
}

// ---------------------------------------------------------------- bouton « Nouveau »
const NEW_CHOICES = [
  ["url", "Lien court", "Destination modifiable, statistiques"],
  ["wifi", "QR Wi-Fi", "Rejoindre un réseau d’un scan"],
  ["vcard", "Contact (vCard)", "Carte de visite à enregistrer"],
  ["event", "Événement (ICS)", "Ajout à l’agenda"],
  ["email", "E-mail", "Message pré-rempli"],
  ["sms", "SMS", "Numéro et texte pré-remplis"],
  ["geo", "Position GPS", "Ouvrir un point sur une carte"],
];
$("#new-menu").innerHTML = NEW_CHOICES.map(([k, label, sub]) => `
  <button type="button" role="menuitem" data-new="${k}" class="new-item type-${k}">${TYPE_ICONS[k]}<span><b>${escapeHtml(label)}</b><small>${escapeHtml(sub)}</small></span></button>`).join("");

function toggleNewMenu(open) {
  const m = $("#new-menu");
  m.hidden = !open;
  $("#btn-new").setAttribute("aria-expanded", String(open));
  if (open) m.querySelector("button")?.focus();
}
$("#btn-new").addEventListener("click", (e) => { e.stopPropagation(); toggleNewMenu($("#new-menu").hidden); });
$("#new-menu").addEventListener("click", (e) => {
  const b = e.target.closest("[data-new]");
  if (!b) return;
  toggleNewMenu(false);
  if (b.dataset.new === "url") openLinkEditor(null);
  else openQrEditor(null, { type: b.dataset.new });
});
$("#new-menu").addEventListener("keydown", (e) => {
  const items = $$("#new-menu [data-new]");
  const i = items.indexOf(document.activeElement);
  if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  if (e.key === "Escape") { e.preventDefault(); toggleNewMenu(false); $("#btn-new").focus(); }
});
document.addEventListener("click", (e) => { if (!e.target.closest(".new-wrap")) toggleNewMenu(false); });

// ---------------------------------------------------------------- éditeur de lien
const ld = {
  dialog: $("#link-dialog"),
  editing: null, // { code, secretId } pour un lien existant, null pour un nouveau
  mode: "url",
  dirty: false,
  designer: null,
};

function currentCode() {
  return ld.editing ? ld.editing.code : ($("#ld-code").value.trim() || "code");
}

ld.designer = createQrDesigner($("#qr-designer"), {
  getText: (track) => (track ? qrUrl(currentCode()) : shortUrl(currentCode())),
  filename: () => `urlhub-${currentCode()}`,
});

function setMode(mode) {
  ld.mode = mode;
  $$("#ld-mode button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.value === mode)));
  $$("#link-form [data-mode]").forEach((el) => { el.hidden = el.dataset.mode !== mode; });
}
$("#ld-mode").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) { setMode(b.dataset.value); ld.dirty = true; }
});

function syncOptions() {
  $$("#link-form .opt-body").forEach((body) => { body.hidden = !$("#" + body.dataset.for).checked; });
}
$$("#link-form .opt input[type=checkbox]").forEach((c) => c.addEventListener("change", () => {
  syncOptions();
  const body = $(`#link-form .opt-body[data-for="${c.id}"]`);
  if (c.checked) body.querySelector("input, textarea")?.focus();
}));

function setTab(tab) {
  $$("#link-dialog [role=tab]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === tab)));
  $$("#link-dialog [data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== tab; });
  if (tab === "qr") ld.designer.refresh();
  if (tab === "stats") loadLinkStats();
}
$$("#link-dialog [role=tab]").forEach((t) => t.addEventListener("click", () => setTab(t.dataset.tab)));

// ---- Collecte détaillée (onglet Données)
function readCollect() {
  const c = {};
  $$("#link-form [data-collect]").forEach((i) => { c[i.dataset.collect] = i.checked; });
  return normalizeCollect(c);
}
function syncCollectPreview() {
  const c = readCollect();
  $("#ld-consent-preview").hidden = !collectEnabled(c);
  $("#ld-consent-list").innerHTML = COLLECT_KEYS.filter((k) => c[k])
    .map((k) => `<li>${escapeHtml(COLLECT_LABELS[k])}</li>`).join("");
  const tab = $('[data-tab="data"]');
  tab.textContent = collectEnabled(c) ? `Données (${COLLECT_KEYS.filter((k) => c[k]).length})` : "Données";
}
$$("#link-form [data-collect]").forEach((i) => i.addEventListener("change", syncCollectPreview));

// ---- Nouvelle page de liens créée depuis l'éditeur de lien
$("#ld-bio-new").addEventListener("click", () => {
  openBioEditor(null, {
    onSaved: (bio) => {
      fillBioSelect(bio.id, bio.title);
      ld.dirty = true;
    },
  });
});

function fillBioSelect(selected, fallbackTitle = "") {
  const sel = $("#ld-bio");
  sel.innerHTML = state.bios.length
    ? state.bios.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.title || "Sans titre")}</option>`).join("")
    : `<option value="">Aucune page de liens</option>`;
  if (selected && !state.bios.some((b) => b.id === selected)) {
    // Page tout juste créée, pas encore reçue par la synchronisation
    if (!state.bios.length) sel.innerHTML = "";
    sel.insertAdjacentHTML("afterbegin", `<option value="${escapeHtml(selected)}">${escapeHtml(fallbackTitle || "Nouvelle page")}</option>`);
  }
  if (selected) sel.value = selected;
  $("#ld-bio-hint").textContent = state.bios.length
    ? "Le lien court mène à cette page. Vous pouvez aussi partager son adresse directe ou l’intégrer à un site."
    : "Aucune page pour l’instant : créez-en une avec « Nouvelle page ».";
}

function updateShortHeader() {
  const tag = $("#ld-short");
  if (ld.editing) {
    tag.hidden = false;
    tag.innerHTML = `<span class="ct-host">${escapeHtml(displayHost())}/</span><span class="ct-code">${escapeHtml(ld.editing.code)}</span>${ICONS.copy}`;
  } else {
    tag.hidden = true;
  }
  $("#ld-heading").textContent = ld.editing ? "Modifier le lien" : "Nouveau lien court";
  $("#ld-save").textContent = ld.editing ? "Enregistrer" : "Créer le lien";
  $("#ld-test").disabled = !ld.editing;
  const code = $("#ld-code");
  code.readOnly = !!ld.editing;
  $("#ld-regen").hidden = !!ld.editing;
  $("#ld-code-hint").textContent = ld.editing
    ? "Le code ne change jamais : le lien partagé et les QR codes imprimés restent valables."
    : "Lettres, chiffres, « - » et « _ », de 3 à 32 caractères. Laissez le code proposé ou choisissez le vôtre.";
  $("#ld-pwd-hint").textContent = ld.editing?.secretId
    ? "Un mot de passe est déjà défini. Laissez vide pour le conserver, ou saisissez-en un nouveau."
    : "La destination n’est lisible qu’avec le bon mot de passe.";
  $('[data-tab="stats"]').disabled = !ld.editing;
}

function openLinkEditor(l = null, tab = "link") {
  ld.editing = l ? { code: l.code, secretId: l.secretId } : null;
  $("#link-form").reset();
  $("#ld-prefix").textContent = displayHost() + "/";
  $("#ld-code").value = l ? l.code : randomCode();
  setMode(l?.mode || "url");
  fillBioSelect(l?.bioId);
  $("#ld-dest").value = l?.destination || "";
  $("#ld-name").value = l?.title || "";
  $("#ld-folder").value = (l ? l.folderId : (tree.byId.has(state.folder) ? state.folder : "")) || "";
  $("#ld-tags").value = l ? l.tags.join(", ") : (state.tag || "");
  $("#ld-notes").value = l?.notes || "";
  $("#ld-active").checked = l ? l.active : true;
  $("#ld-exp-on").checked = !!l?.expiresAt;
  $("#ld-exp").value = l?.expiresAt ? toLocalInput(l.expiresAt) : "";
  $("#ld-max-on").checked = !!l?.maxClicks;
  $("#ld-max").value = l?.maxClicks || "";
  $("#ld-pwd-on").checked = !!l?.protected;
  $("#ld-pwd").value = "";
  $("#ld-inter-on").checked = !!l?.interstitial;
  $("#ld-inter-text").value = l?.interstitialText || "";
  const col = normalizeCollect(l?.collect);
  $$("#link-form [data-collect]").forEach((i) => { i.checked = col[i.dataset.collect]; });
  syncCollectPreview();
  syncOptions();
  updateShortHeader();
  ld.designer.setConfig(l?.qr || null);
  $("#ld-stats").innerHTML = "";
  ld.dirty = false;
  setTab(tab);
  if (!ld.dialog.open) ld.dialog.showModal();
  if (tab === "link") ($("#ld-dest").value ? $("#ld-name") : $("#ld-dest")).focus();
}


// Créer un dossier ou un sous-dossier sans quitter l'éditeur de lien.
// Le dossier choisi dans la liste est proposé comme parent ; le nouveau dossier est sélectionné.
$("#ld-new-folder").addEventListener("click", async () => {
  const f = await promptNewFolder($("#ld-folder").value || null);
  if (!f) return;
  $("#ld-folder").value = f.id;
  ld.dirty = true;
});

$("#ld-regen").addEventListener("click", () => {
  $("#ld-code").value = randomCode();
  ld.designer.refresh();
  checkCode();
});

const checkCode = debounce(async () => {
  if (ld.editing) return;
  const hint = $("#ld-code-hint");
  const code = $("#ld-code").value.trim();
  ld.designer.refresh();
  if (!code) return;
  if (!CODE_PATTERN.test(code)) { hint.textContent = "Lettres, chiffres, « - » et « _ » uniquement, de 3 à 32 caractères."; hint.dataset.state = "bad"; return; }
  if (RESERVED_CODES.has(code.toLowerCase())) { hint.textContent = "Ce code est réservé par le site. Choisissez-en un autre."; hint.dataset.state = "bad"; return; }
  try {
    const free = await isCodeAvailable(code);
    hint.textContent = free ? "Ce code est disponible." : "Ce code est déjà pris. Choisissez-en un autre.";
    hint.dataset.state = free ? "ok" : "bad";
  } catch { /* vérifié de nouveau à l'enregistrement */ }
}, 350);
$("#ld-code").addEventListener("input", checkCode);

$("#link-form").addEventListener("input", () => { ld.dirty = true; });
$("#link-form").addEventListener("click", (e) => {
  if (e.target.closest("#qr-designer [role=radio], #qr-designer [data-preset], #qr-designer [data-act=logo-remove]")) ld.dirty = true;
});

$("#ld-short").addEventListener("click", async () => {
  if (ld.editing && await copyText(shortUrl(ld.editing.code))) toast("Lien court copié.");
});

$("#ld-test").addEventListener("click", () => {
  if (ld.editing) window.open(shortUrl(ld.editing.code) + "?preview", "_blank", "noopener");
});

async function closeLinkEditor() {
  if (ld.dirty) {
    const ok = await ask({ title: "Fermer sans enregistrer ?", text: "Vos modifications seront perdues.", ok: "Fermer sans enregistrer", danger: true });
    if (!ok) return;
  }
  ld.dialog.close();
}
$$("#link-dialog [data-close]").forEach((b) => b.addEventListener("click", closeLinkEditor));
ld.dialog.addEventListener("cancel", (e) => { e.preventDefault(); closeLinkEditor(); });

function fieldError(tab, el, message) {
  setTab(tab);
  toast(message, "error");
  el?.focus();
}

$("#link-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = {
    mode: ld.mode,
    title: $("#ld-name").value.trim(),
    notes: $("#ld-notes").value.trim(),
    folderId: $("#ld-folder").value || null,
    tags: $("#ld-tags").value.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean),
    active: $("#ld-active").checked,
    interstitial: $("#ld-inter-on").checked,
    interstitialText: $("#ld-inter-text").value.trim(),
    protected: $("#ld-pwd-on").checked,
    qr: ld.designer.getConfig(),
    collect: readCollect(),
    destination: null,
    bioId: null,
    expiresAt: null,
    maxClicks: null,
  };
  if (data.mode === "url") {
    data.destination = normalizeUrl($("#ld-dest").value);
    if (!data.destination) return fieldError("link", $("#ld-dest"), "Destination invalide : saisissez une adresse complète (https://…, mailto:, tel:).");
  } else {
    data.bioId = $("#ld-bio").value;
    if (!data.bioId) return fieldError("link", $("#ld-bio"), "Choisissez une page de liens.");
  }
  if ($("#ld-exp-on").checked) {
    const d = $("#ld-exp").value ? new Date($("#ld-exp").value) : null;
    if (!d || isNaN(d)) return fieldError("access", $("#ld-exp"), "Choisissez une date d’expiration.");
    data.expiresAt = d;
  }
  if ($("#ld-max-on").checked) {
    const n = Math.floor(Number($("#ld-max").value));
    if (!(n >= 1)) return fieldError("access", $("#ld-max"), "La limite doit être un nombre supérieur ou égal à 1.");
    data.maxClicks = n;
  }
  const pwd = $("#ld-pwd").value;
  if (data.protected) {
    if (pwd && pwd.length < 4) return fieldError("access", $("#ld-pwd"), "Le mot de passe doit contenir au moins 4 caractères.");
    if (!pwd && !ld.editing?.secretId) return fieldError("access", $("#ld-pwd"), "Saisissez un mot de passe pour protéger ce lien.");
  }

  const btn = $("#ld-save");
  btn.disabled = true;
  try {
    if (ld.editing) {
      const prev = state.links.find((x) => x.code === ld.editing.code) || ld.editing;
      ld.editing.secretId = await updateLink({ ...prev, secretId: ld.editing.secretId ?? prev.secretId }, data, data.protected ? pwd : "");
      toast("Lien enregistré.");
    } else {
      const code = $("#ld-code").value.trim();
      if (code && !CODE_PATTERN.test(code)) return fieldError("link", $("#ld-code"), "Code invalide : lettres, chiffres, « - » et « _ », 3 à 32 caractères.");
      const created = await createLink(state.user.uid, { ...data, code }, data.protected ? pwd : "");
      ld.editing = { code: created.code, secretId: created.secretId };
      const copied = await copyText(shortUrl(created.code));
      toast(copied ? "Lien créé et copié dans le presse-papiers." : "Lien créé.");
    }
    $("#ld-pwd").value = "";
    ld.dirty = false;
    updateShortHeader();
  } catch (err) {
    toast(err.message || "Enregistrement impossible.", "error");
  } finally {
    btn.disabled = false;
  }
});

async function loadLinkStats() {
  const box = $("#ld-stats");
  if (!ld.editing) { box.innerHTML = `<p class="muted">Les statistiques apparaissent une fois le lien créé.</p>`; return; }
  const l = state.links.find((x) => x.code === ld.editing.code);
  if (!l) return;
  box.innerHTML = `<p class="muted">Chargement…</p>`;
  try {
    const clicks = await fetchClicks(l.code, 1000);
    const agg = aggregate(clicks, 30);
    const used = l.clickCount + l.scanCount;
    box.innerHTML = `
      <dl class="kv">
        <div><dt>Clics</dt><dd class="c-link">${l.clickCount}</dd></div>
        <div><dt>Scans</dt><dd class="c-qr">${l.scanCount}</dd></div>
        <div><dt>Dernière utilisation</dt><dd>${escapeHtml(relativeTime(l.lastClickAt))}</dd></div>
        <div><dt>Créé le</dt><dd>${escapeHtml(formatDate(l.createdAt))}</dd></div>
      </dl>
      ${l.maxClicks ? `<div class="limit"><span>${used} / ${l.maxClicks} utilisations</span><progress max="${l.maxClicks}" value="${Math.min(used, l.maxClicks)}"></progress></div>` : ""}
      <h3>30 derniers jours</h3>
      ${dailyChartSvg(agg.buckets)}
      <div class="stats-grid">
        <section><h3>Appareils</h3>${breakdownHtml(agg.devices, { labels: DEVICE_LABELS })}</section>
        <section><h3>Provenance</h3>${breakdownHtml(agg.referrers)}</section>
      </div>
      ${detailsHtml(agg) || (collectEnabled(l.collect) ? `<p class="hint">Collecte détaillée activée : les données apparaîtront ici dès que des visiteurs l’auront acceptée.</p>` : "")}
      <h3>Dernières utilisations</h3>
      ${recentListHtml(clicks)}
      ${clicks.length >= 1000 ? `<p class="hint">Les graphiques portent sur les 1 000 dernières utilisations.</p>` : ""}`;
  } catch (err) {
    box.innerHTML = `<p class="error">Statistiques indisponibles : ${escapeHtml(err.message)}</p>`;
  }
}

// ---------------------------------------------------------------- pages de liens (liste)
function renderBios() {
  const list = $("#bio-list");
  $("#bios-empty").hidden = state.bios.length > 0;
  $("#bios-empty").innerHTML = `<p><strong>Aucune page de liens.</strong> Créez-en une pour regrouper plusieurs liens derrière un seul lien court.</p>`;
  list.innerHTML = state.bios.map((b) => {
    const links = state.links.filter((l) => l.mode === "bio" && l.bioId === b.id);
    const count = (b.items || []).filter((i) => i.type !== "header").length;
    return `
    <li class="bio-row" data-bio="${escapeHtml(b.id)}">
      <div class="bio-thumb">${renderBioHtml(b, { preview: true })}</div>
      <div class="bio-info">
        <p class="lr-title">${escapeHtml(b.title || "Sans titre")}</p>
        <p class="muted">${count} lien${count > 1 ? "s" : ""}${b.published === false ? ", non publiée" : ""}</p>
        <a class="bio-url" href="${escapeHtml(bioUrl(b))}" target="_blank" rel="noopener">${escapeHtml(bioUrl(b).replace(/^https?:\/\//, ""))}</a>
        <p class="bio-shorts">${links.length
          ? links.map((l) => `<button type="button" class="code-tag" data-bcopy="${escapeHtml(l.code)}"><span class="ct-host">${escapeHtml(displayHost())}/</span><span class="ct-code">${escapeHtml(l.code)}</span>${ICONS.copy}</button>`).join("")
          : `<span class="muted small">Aucun lien court ne mène à cette page.</span>`}</p>
      </div>
      <div class="bio-actions">
        <button type="button" class="btn btn-sm" data-bact="edit">Modifier</button>
        <button type="button" class="btn btn-sm" data-bact="short">${links.length ? "Ajouter un lien court" : "Créer un lien court"}</button>
        <button type="button" class="btn btn-sm" data-bact="embed">Partager et intégrer</button>
      </div>
    </li>`;
  }).join("");
}

$("#btn-new-bio").addEventListener("click", () => openBioEditor(null));

$("#bio-list").addEventListener("click", async (e) => {
  const copy = e.target.closest("[data-bcopy]");
  if (copy) { if (await copyText(shortUrl(copy.dataset.bcopy))) toast("Lien court copié."); return; }
  const btn = e.target.closest("[data-bact]");
  if (!btn) return;
  const bio = state.bios.find((b) => b.id === btn.closest("[data-bio]").dataset.bio);
  if (!bio) return;
  if (btn.dataset.bact === "edit") openBioEditor(bio);
  if (btn.dataset.bact === "short") createShortForBio(bio);
  if (btn.dataset.bact === "embed") openEmbed(bio);
});

async function createShortForBio(bio) {
  try {
    const { code } = await createLink(state.user.uid, { mode: "bio", bioId: bio.id, title: bio.title, active: true, tags: [] });
    await copyText(shortUrl(code));
    toast(`Lien court ${code} créé et copié.`);
  } catch (err) {
    toast(err.message, "error");
  }
}

// ---------------------------------------------------------------- éditeur de page de liens
const bd = { dialog: $("#bio-dialog"), draft: null, dirty: false, onSaved: null, slugTouched: false };

$("#bd-presets").innerHTML = Object.keys(THEME_PRESETS)
  .map((p) => `<button type="button" class="chip" data-theme="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join("");

function bdPreview() {
  // Aperçu tolérant : une adresse saisie sans « https:// » s'affiche déjà
  const items = bd.draft.items.map((it) => (it.type === "header" ? it : { ...it, url: normalizeUrl(it.url) || it.url }));
  $("#bd-preview").innerHTML = renderBioHtml({ ...bd.draft, items }, { preview: true });
}

function bdSeg(id, value) {
  $$(`#${id} button`).forEach((b) => b.setAttribute("aria-checked", String(b.dataset.value === value)));
}

function bdFillTheme() {
  const t = bd.draft.theme;
  $("#bd-bg").value = t.bg;
  $("#bd-text").value = t.text;
  $("#bd-btn").value = t.btnBg;
  $("#bd-btn-text").value = t.btnText;
  $("#bd-grad-on").checked = !!t.bg2;
  $("#bd-bg2").value = t.bg2 || t.bg;
  $("#bd-bg2-wrap").hidden = !t.bg2;
  bdSeg("bd-btnstyle", t.btnStyle);
  bdSeg("bd-font", t.font);
}

function bdRenderItems() {
  const items = bd.draft.items;
  $("#bd-items").innerHTML = items.length ? items.map((it, i) => `
    <li class="bd-item ${it.type === "header" ? "is-header" : ""}" data-i="${i}">
      <div class="bd-item-fields">
        <input type="text" data-k="label" value="${escapeHtml(it.label)}" maxlength="80" placeholder="${it.type === "header" ? "Intertitre" : "Texte du bouton"}" aria-label="${it.type === "header" ? "Intertitre" : "Texte du bouton"}">
        ${it.type === "header" ? "" : `<input type="text" data-k="url" inputmode="url" value="${escapeHtml(it.url)}" placeholder="https://…" spellcheck="false" aria-label="Adresse">`}
      </div>
      <div class="bd-item-tools">
        <button type="button" class="icon-btn xs" data-move="-1" aria-label="Monter" ${i === 0 ? "disabled" : ""}>${ICONS.up}</button>
        <button type="button" class="icon-btn xs" data-move="1" aria-label="Descendre" ${i === items.length - 1 ? "disabled" : ""}>${ICONS.down}</button>
        <button type="button" class="icon-btn xs danger" data-remove aria-label="Retirer">${ICONS.trash}</button>
      </div>
    </li>`).join("") : `<li class="muted small">Aucun élément.</li>`;
}

function openBioEditor(bio, { onSaved = null } = {}) {
  bd.onSaved = onSaved;
  bd.draft = bio
    ? { ...bio, slug: bio.slug || "", savedSlug: bio.slug || "", theme: { ...DEFAULT_THEME, ...(bio.theme || {}) }, items: (bio.items || []).map((i) => ({ ...i })), isNew: false }
    : newBio();
  bd.slugTouched = !!bd.draft.slug;
  $("#bd-prefix").textContent = "/@";
  $("#bd-prefix").title = displayHost() + "/@";
  $("#bd-slug").value = bd.draft.slug || "";
  $("#bd-slug-hint").textContent = bd.draft.slug ? `Page complète : ${displayHost()}/@${bd.draft.slug}` : "Lettres minuscules, chiffres et tirets. La page sera accessible directement à cette adresse.";
  delete $("#bd-slug-hint").dataset.state;
  if (!bd.draft.slug) suggestSlug(bd.draft.title, bd.draft.id).then((sl) => {
    if (!bd.slugTouched && bd.draft && !bd.draft.slug) { bd.draft.slug = sl; $("#bd-slug").value = sl; }
  }).catch(() => {});
  syncBioFoot();
  $("#bd-heading").textContent = bio ? "Modifier la page de liens" : "Nouvelle page de liens";
  $("#bd-title").value = bd.draft.title;
  $("#bd-desc").value = bd.draft.description || "";
  const av = bd.draft.avatar || "";
  $("#bd-avatar-text").value = av.startsWith("data:") ? "" : av;
  $("#bd-published").checked = bd.draft.published !== false;
  $("#bd-delete").hidden = !bio;
  bdFillTheme();
  bdRenderItems();
  bdPreview();
  bd.dirty = false;
  bd.dialog.showModal();
  $("#bd-title").focus();
}

const bdChange = () => { bd.dirty = true; bdPreview(); };

$("#bd-title").addEventListener("input", (e) => {
  bd.draft.title = e.target.value;
  // Tant que l'adresse n'a pas été choisie à la main, elle suit le titre
  if (!bd.slugTouched && !bd.draft.savedSlug) { bd.draft.slug = slugify(e.target.value); $("#bd-slug").value = bd.draft.slug; checkBioSlug(); }
  bdChange();
});

function syncBioFoot() {
  const saved = !bd.draft.isNew;
  $("#bd-open").disabled = !saved;
  $("#bd-embed").disabled = !saved;
}

const checkBioSlug = debounce(async () => {
  const hint = $("#bd-slug-hint");
  const slug = bd.draft.slug;
  if (!slug) { hint.textContent = "Sans adresse, la page reste accessible par son lien court et son adresse technique."; delete hint.dataset.state; return; }
  try {
    const r = await checkSlug(slug, bd.draft.id);
    hint.textContent = r.ok ? `La page sera accessible à ${displayHost()}/@${slug}` : r.reason;
    hint.dataset.state = r.ok ? "ok" : "bad";
  } catch { /* vérifié de nouveau à l'enregistrement */ }
}, 350);

$("#bd-slug").addEventListener("input", (e) => {
  bd.slugTouched = true;
  const clean = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-").slice(0, 40);
  if (clean !== e.target.value) e.target.value = clean;
  bd.draft.slug = clean;
  bd.dirty = true;
  checkBioSlug();
});

$("#bd-open").addEventListener("click", () => {
  if (!bd.draft.isNew) window.open(bioUrl({ id: bd.draft.id, slug: bd.draft.savedSlug }), "_blank", "noopener");
});
$("#bd-embed").addEventListener("click", () => {
  if (!bd.draft.isNew) openEmbed({ ...bd.draft, slug: bd.draft.savedSlug });
});
$("#bd-desc").addEventListener("input", (e) => { bd.draft.description = e.target.value; bdChange(); });
$("#bd-avatar-text").addEventListener("input", (e) => { bd.draft.avatar = e.target.value; bdChange(); });
$("#bd-avatar-clear").addEventListener("click", () => { bd.draft.avatar = ""; $("#bd-avatar-text").value = ""; bdChange(); });
$("#bd-avatar-file").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    bd.draft.avatar = await imageFileToDataUrl(f, 256);
    $("#bd-avatar-text").value = "";
    bdChange();
  } catch (err) {
    toast(err.message, "error");
  }
});
$("#bd-published").addEventListener("change", (e) => { bd.draft.published = e.target.checked; bd.dirty = true; });

[["bd-bg", "bg"], ["bd-text", "text"], ["bd-btn", "btnBg"], ["bd-btn-text", "btnText"], ["bd-bg2", "bg2"]].forEach(([id, key]) => {
  $("#" + id).addEventListener("input", (e) => { bd.draft.theme[key] = e.target.value; bdChange(); });
});
$("#bd-grad-on").addEventListener("change", (e) => {
  bd.draft.theme.bg2 = e.target.checked ? $("#bd-bg2").value : "";
  $("#bd-bg2-wrap").hidden = !e.target.checked;
  bdChange();
});
$("#bd-btnstyle").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) { bd.draft.theme.btnStyle = b.dataset.value; bdSeg("bd-btnstyle", b.dataset.value); bdChange(); }
});
$("#bd-font").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) { bd.draft.theme.font = b.dataset.value; bdSeg("bd-font", b.dataset.value); bdChange(); }
});
$("#bd-presets").addEventListener("click", (e) => {
  const b = e.target.closest("[data-theme]");
  if (!b) return;
  bd.draft.theme = { ...THEME_PRESETS[b.dataset.theme] };
  bdFillTheme();
  bdChange();
});

$("#bd-add-link").addEventListener("click", () => {
  bd.draft.items.push({ id: randomId(8), type: "link", label: "", url: "" });
  bdRenderItems();
  bdChange();
  $("#bd-items li:last-child input")?.focus();
});
$("#bd-add-header").addEventListener("click", () => {
  bd.draft.items.push({ id: randomId(8), type: "header", label: "", url: "" });
  bdRenderItems();
  bdChange();
  $("#bd-items li:last-child input")?.focus();
});
$("#bd-items").addEventListener("input", (e) => {
  const li = e.target.closest("[data-i]");
  if (!li) return;
  bd.draft.items[Number(li.dataset.i)][e.target.dataset.k] = e.target.value;
  bdChange();
});
$("#bd-items").addEventListener("click", (e) => {
  const li = e.target.closest("[data-i]");
  if (!li) return;
  const i = Number(li.dataset.i);
  const items = bd.draft.items;
  const mv = e.target.closest("[data-move]");
  if (mv) {
    const j = i + Number(mv.dataset.move);
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
  } else if (e.target.closest("[data-remove]")) {
    items.splice(i, 1);
  } else return;
  bdRenderItems();
  bdChange();
});

async function closeBioEditor() {
  if (bd.dirty) {
    const ok = await ask({ title: "Fermer sans enregistrer ?", text: "Vos modifications seront perdues.", ok: "Fermer sans enregistrer", danger: true });
    if (!ok) return;
  }
  bd.dialog.close();
}
$$("#bio-dialog [data-close]").forEach((b) => b.addEventListener("click", closeBioEditor));
bd.dialog.addEventListener("cancel", (e) => { e.preventDefault(); closeBioEditor(); });

$("#bio-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const d = bd.draft;
  if (!d.title.trim()) { toast("Donnez un titre à la page.", "error"); $("#bd-title").focus(); return; }
  d.slug = String(d.slug || "").replace(/^-+|-+$/g, "");
  if (d.slug && !SLUG_PATTERN.test(d.slug)) { toast("Adresse invalide : 3 à 40 caractères, lettres minuscules, chiffres et tirets.", "error"); $("#bd-slug").focus(); return; }
  for (let i = 0; i < d.items.length; i++) {
    const it = d.items[i];
    if (it.type === "header") continue;
    const url = normalizeUrl(it.url);
    if (!url) {
      toast(`Adresse invalide pour « ${it.label || "élément " + (i + 1)} ».`, "error");
      $(`#bd-items [data-i="${i}"] [data-k=url]`)?.focus();
      return;
    }
    it.url = url;
    if (!it.label.trim()) it.label = hostOf(url);
  }
  const btn = $("#bd-save");
  btn.disabled = true;
  try {
    d.savedSlug = await saveBio(state.user.uid, d);
    $("#bd-slug").value = d.slug;
    const wasNew = d.isNew;
    d.isNew = false;
    bd.dirty = false;
    $("#bd-delete").hidden = false;
    syncBioFoot();
    bdRenderItems();
    bdPreview();
    toast(wasNew
      ? (d.savedSlug ? `Page créée : ${displayHost()}/@${d.savedSlug}` : "Page créée.")
      : "Page enregistrée.");
    if (bd.onSaved) { bd.onSaved({ ...d }); }
  } catch (err) {
    toast(err.message || "Enregistrement impossible.", "error");
  } finally {
    btn.disabled = false;
  }
});

$("#bd-delete").addEventListener("click", async () => {
  const d = bd.draft;
  const links = state.links.filter((l) => l.mode === "bio" && l.bioId === d.id);
  const ok = await ask({
    title: `Supprimer « ${d.title} » ?`,
    text: links.length ? `${links.length} lien(s) court(s) mènent à cette page : ils afficheront « page introuvable ». Redirigez-les d’abord si besoin.` : "Cette action est définitive.",
    ok: "Supprimer la page", danger: true,
  });
  if (!ok) return;
  try {
    await deleteBio({ id: d.id, slug: d.savedSlug });
    bd.dirty = false;
    bd.dialog.close();
    toast("Page supprimée.");
  } catch (err) {
    toast(err.message, "error");
  }
});

// ---------------------------------------------------------------- partager et intégrer une page
const em = { dialog: $("#embed-dialog"), bio: null };

function embedCode() {
  const b = em.bio;
  const w = Math.max(240, Math.min(1200, Number($("#em-width").value) || 420));
  const h = Math.max(200, Math.min(2000, Number($("#em-height").value) || 560));
  const auto = $("#em-auto").checked;
  const src = bioEmbedUrl(b, { newTab: $("#em-newtab").checked, transparent: $("#em-clear").checked });
  const radius = $("#em-round").checked ? "border-radius:12px;" : "";
  const name = `urlhub-${b.slug || b.id}`;
  const title = escapeHtml(b.title || "Liens");
  const iframe = `<iframe src="${src}" title="${title}" id="${name}" width="100%" height="${h}" `
    + `style="display:block;width:100%;max-width:${w}px;margin:0 auto;border:0;${radius}overflow:hidden" `
    + `loading="lazy" referrerpolicy="strict-origin-when-cross-origin"${$("#em-clear").checked ? ` allowtransparency="true"` : ""}></iframe>`;
  if (!auto) return { code: iframe, src, w, h };
  // Ajuste la hauteur : la page intégrée envoie sa hauteur via postMessage
  const script = `<script>(function(){var f=document.getElementById("${name}");`
    + `window.addEventListener("message",function(e){if(!f||e.source!==f.contentWindow)return;`
    + `var d=e.data;if(d&&d.type==="urlhub:bio-height"&&d.height>0)f.style.height=Math.ceil(d.height)+"px";});})();<\/script>`;
  return { code: `${iframe}\n${script}`, src, w, h };
}

function renderEmbed() {
  const { code, src, w, h } = embedCode();
  $("#em-code").value = code;
  const stage = $("#em-stage");
  // Aperçu réel de la page publiée (la hauteur suit le contenu si l'option est cochée)
  const frame = stage.querySelector("iframe") || document.createElement("iframe");
  if (!frame.isConnected) {
    frame.title = "Aperçu de la page intégrée";
    frame.setAttribute("loading", "lazy");
    stage.appendChild(frame);
  }
  if (frame.getAttribute("src") !== src) frame.src = src;
  frame.style.cssText = `width:100%;max-width:${w}px;height:${h}px;border:0;${$("#em-round").checked ? "border-radius:12px;" : ""}`;
  frame.dataset.auto = $("#em-auto").checked ? "1" : "";
}

window.addEventListener("message", (e) => {
  const frame = $("#em-stage iframe");
  if (!frame || e.source !== frame.contentWindow || !frame.dataset.auto) return;
  const d = e.data;
  if (d && d.type === "urlhub:bio-height" && d.height > 0) frame.style.height = Math.ceil(d.height) + "px";
});

function openEmbed(bio) {
  em.bio = bio;
  $("#em-sub").textContent = bio.title || "Page de liens";
  $("#em-page").value = bioUrl(bio);
  $("#em-stage").innerHTML = "";
  renderEmbed();
  if (bio.published === false) toast("Cette page n’est pas publiée : elle restera invisible tant que vous ne la publiez pas.", "error");
  em.dialog.showModal();
}

["em-width", "em-height", "em-auto", "em-newtab", "em-clear", "em-round"].forEach((id) => {
  $("#" + id).addEventListener("input", debounce(renderEmbed, 250));
});
em.dialog.addEventListener("click", async (e) => {
  if (e.target.closest("[data-close]")) { em.dialog.close(); return; }
  const c = e.target.closest("[data-copy]");
  if (c && await copyText($("#" + c.dataset.copy).value)) {
    toast(c.dataset.copy === "em-code" ? "Code d’intégration copié." : "Adresse copiée.");
  }
});

// ---------------------------------------------------------------- éditeur de QR code multi-usages
// Wi-Fi, contact (vCard), événement (ICS), e-mail, SMS, position GPS.
// Le contenu est encodé directement dans le code (QR « statique »). La fiche est enregistrée dans
// qrcodes/{id} (privé). La clé Wi-Fi n'est jamais enregistrée : elle vit seulement dans le champ.
const qd = {
  dialog: $("#qr-dialog"),
  type: "wifi",
  editing: null,        // élément enregistré, ou null
  drafts: {},           // données saisies par type (changer de type ne perd rien)
  dirty: false,
  showAll: false,       // affiche toutes les erreurs (après une tentative d'enregistrement)
  valid: false,
  designers: {},        // un décorateur par type (modèles et réglages propres à chaque usage)
};

const qdData = () => qd.drafts[qd.type];
const fieldType = (f, d) => (typeof f.type === "function" ? f.type(d) : f.type || "text");

$("#qd-type").innerHTML = QR_TYPE_KEYS.map((k) => `
  <button type="button" role="radio" class="chip chip-type type-${k}" data-qtype="${k}" aria-checked="false">${TYPE_ICONS[k]}${escapeHtml(TYPE_LABEL[k])}</button>`).join("");

function fieldHtml(f, d) {
  const id = `qd-f-${f.key}`;
  const type = fieldType(f, d);
  const cls = `field${f.full ? " full" : ""}`;
  const hint = `<span class="hint" data-hint="${f.key}">${escapeHtml(f.hint || "")}</span>`;
  const hidden = f.show && !f.show(d) ? " hidden" : "";
  const attrs = (extra = "") => `id="${id}" data-k="${f.key}"${f.maxlength ? ` maxlength="${f.maxlength}"` : ""}${f.placeholder ? ` placeholder="${escapeHtml(f.placeholder)}"` : ""}${f.inputmode ? ` inputmode="${f.inputmode}"` : ""} autocomplete="${f.autocomplete || "off"}" ${extra}`;
  const v = d[f.key];
  switch (type) {
    case "checkbox":
      return `<label class="check full" data-field="${f.key}"${hidden}><input type="checkbox" ${attrs()} ${v ? "checked" : ""}> ${escapeHtml(f.label)}</label>`;
    case "button":
      return `<div class="full qd-action" data-field="${f.key}"${hidden}><button type="button" class="btn btn-ghost" data-action="${f.key}">${TYPE_ICONS.geo}${escapeHtml(f.label)}</button><span class="hint" data-hint="${f.key}"></span></div>`;
    case "select":
      return `<label class="${cls}" data-field="${f.key}"${hidden}>${escapeHtml(f.label)}<select ${attrs()}>${f.options.map(([k, l]) => `<option value="${escapeHtml(k)}"${k === v ? " selected" : ""}>${escapeHtml(l)}</option>`).join("")}</select>${hint}</label>`;
    case "textarea":
      return `<label class="${cls}" data-field="${f.key}"${hidden}>${escapeHtml(f.label)}<textarea rows="3" ${attrs()}>${escapeHtml(v || "")}</textarea>${hint}</label>`;
    case "secret":
      return `<div class="${cls}" data-field="${f.key}"${hidden}>
        <label for="${id}">${escapeHtml(f.label)}</label>
        <div class="pwd-input">
          <input type="password" ${attrs('spellcheck="false" autocapitalize="off" data-lpignore="true" data-1p-ignore')} value="${escapeHtml(v || "")}">
          <button type="button" class="btn btn-ghost" data-reveal="${id}" aria-pressed="false" aria-controls="${id}">Afficher</button>
        </div>${hint}</div>`;
    default:
      return `<label class="${cls}" data-field="${f.key}"${hidden}>${escapeHtml(f.label)}<input type="${type}" ${attrs('spellcheck="false"')} value="${escapeHtml(v ?? "")}">${hint}</label>`;
  }
}

function renderQrFields() {
  const t = QR_TYPES[qd.type];
  const d = qdData();
  $("#qd-content").innerHTML = t.fields.map((f) => fieldHtml(f, d)).join("");
}

function readQrFields() {
  const d = qdData();
  $$("#qd-content [data-k]").forEach((el) => { d[el.dataset.k] = el.type === "checkbox" ? el.checked : el.value; });
  return d;
}

function qrDesigner(type) {
  if (qd.designers[type]) return qd.designers[type];
  const host = document.createElement("div");
  host.dataset.qtype = type;
  $("#qd-designers").appendChild(host);
  const t = QR_TYPES[type];
  qd.designers[type] = createQrDesigner(host, {
    tracking: false,
    getText: () => (qd.type === type && qd.valid ? t.payload(qdData()) : null),
    displayText: () => t.display(qdData()),
    filename: () => t.filename(qdData()),
    emptyText: type === "wifi" && qd.editing && qdData().security !== "nopass" && !qdData().password
      ? "Saisissez la clé du réseau pour afficher le QR code : elle n’est jamais enregistrée."
      : "Complétez le formulaire pour afficher le QR code.",
    successText: "Lecture réussie : le code contient bien ces informations.",
    presets: t.presets || {},
    defaults: t.defaults || {},
  });
  return qd.designers[type];
}

function showDesigner() {
  $$("#qd-designers > [data-qtype]").forEach((el) => { el.hidden = el.dataset.qtype !== qd.type; });
}

/** Lit le formulaire, vérifie, met à jour les messages et l'aperçu. */
function syncQr() {
  const t = QR_TYPES[qd.type];
  const d = readQrFields();
  const { errors, warnings } = t.validate(d);
  qd.valid = !Object.keys(errors).length;

  for (const f of t.fields) {
    const wrap = $(`#qd-content [data-field="${f.key}"]`);
    if (wrap && f.show) wrap.hidden = !f.show(d);
    const hint = $(`#qd-content [data-hint="${f.key}"]`);
    if (!hint || f.type === "button" || f.transient) continue;
    const touched = qd.showAll || (d[f.key] !== "" && d[f.key] != null && d[f.key] !== false);
    const bad = touched && errors[f.key];
    hint.textContent = bad ? errors[f.key] : f.hint || "";
    hint.dataset.state = bad ? "bad" : "";
  }
  // Erreur « globale » portée par un champ (ex. contact sans nom) : affichée après une tentative
  $("#qd-warnings").innerHTML = (qd.valid ? warnings : [])
    .map((w) => `<li>${escapeHtml(w)}</li>`).join("");

  const isWifi = qd.type === "wifi";
  $("#qd-print").hidden = !isWifi;
  $("#qd-print-btn").disabled = !qd.valid;
  $("#qd-print-pwd").closest("label").hidden = !isWifi || d.security === "nopass";
  $("#qd-file").hidden = !t.file;
  if (t.file) { $("#qd-file").textContent = t.file.label; $("#qd-file").disabled = !qd.valid; }
  qrDesigner(qd.type).refresh();
  renderQrMini();
}

/** Aperçu miniature (onglet Contenu), avec l'apparence choisie dans l'onglet QR code. */
function renderQrMini() {
  const box = $("#qd-mini");
  if (!qd.valid) { box.textContent = "Aperçu du QR code"; return; }
  try {
    const cfg = { ...qrDesigner(qd.type).getConfig(), frame: "none", margin: 1 };
    box.innerHTML = renderQrSvg(QR_TYPES[qd.type].payload(qdData()), cfg).svg;
  } catch (err) {
    box.textContent = err.message;
  }
}

function setQrTab(tab) {
  $$("#qr-dialog [data-qtab]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.qtab === tab)));
  $$("#qr-dialog [data-qpanel]").forEach((p) => { p.hidden = p.dataset.qpanel !== tab; });
  if (tab === "design") qrDesigner(qd.type).refresh();
  else renderQrMini();
  $(".qd-body").scrollTop = 0;
}
$$("#qr-dialog [data-qtab]").forEach((t) => t.addEventListener("click", () => setQrTab(t.dataset.qtab)));
$("#qd-mini").addEventListener("click", () => setQrTab("design"));
const syncQrSoon = debounce(syncQr, 80);

function setQrType(type, { focus = true } = {}) {
  qd.type = type;
  if (!qd.drafts[type]) qd.drafts[type] = { ...QR_TYPES[type].empty };
  const t = QR_TYPES[type];
  $$("#qd-type [data-qtype]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.qtype === type)));
  $("#qd-intro").textContent = t.intro || "";
  const priv = $("#qd-privacy");
  priv.hidden = !t.privacy;
  priv.querySelector("span").innerHTML = t.privacy || "";
  renderQrFields();
  qrDesigner(type);
  showDesigner();
  syncQr();
  updateQrHeader();
  if (focus) $("#qd-content [data-k]")?.focus();
}

function updateQrHeader() {
  const label = TYPE_LABEL[qd.type];
  $("#qd-heading").textContent = qd.editing ? `QR code ${label}` : "Nouveau QR code";
  $("#qd-sub").textContent = qd.editing ? (qd.editing.title || QR_TYPES[qd.type].defaultTitle(qdData()) || "") : "Contenu encodé directement dans le code, sans lien court.";
  $("#qd-type").hidden = !!qd.editing;
  $("#qd-delete").hidden = !qd.editing;
  $("#qd-save").textContent = qd.editing ? "Enregistrer" : "Créer le QR code";
}

/** Ouvre l'éditeur. item = QR code existant ou null ; type = type d'un nouveau QR code. */
function openQrEditor(item = null, { type = "wifi", focus = "content" } = {}) {
  qd.editing = item ? { id: item.id, title: item.title } : null;
  qd.drafts = {};
  qd.showAll = false;
  const t = item ? item.type : type;
  if (item) qd.drafts[t] = { ...QR_TYPES[t].empty, ...item.data, password: "" };
  $("#qd-name").value = item?.title || "";
  $("#qd-folder").value = (item ? item.folderId : (tree.byId.has(state.folder) ? state.folder : "")) || "";
  $("#qd-tags").value = item ? item.tags.join(", ") : (state.tag || "");
  $("#qd-notes").value = item?.notes || "";
  $("#qd-print-pwd").checked = false;
  // Le message « clé à ressaisir » dépend de l'élément ouvert : on recrée le décorateur Wi-Fi
  if (qd.designers.wifi) { $('#qd-designers > [data-qtype="wifi"]')?.remove(); delete qd.designers.wifi; }
  setQrType(t, { focus: false });
  qrDesigner(t).setConfig(item?.qr || { ...(QR_TYPES[t].defaults || {}) });
  qd.dirty = false;
  if (!qd.dialog.open) qd.dialog.showModal();
  // Wi-Fi rouvert : la clé n'est pas enregistrée, on commence par la demander
  const needKey = item && t === "wifi" && !qd.valid;
  setQrTab(focus === "design" && !needKey ? "design" : "content");
  if (needKey || focus !== "design") {
    (needKey ? $("#qd-content [data-k=password]") : $("#qd-content [data-k]"))?.focus();
  }
}

/** La clé Wi-Fi ne doit survivre ni à la fermeture de l'éditeur, ni à la page. */
function forgetQrSecrets() {
  for (const d of Object.values(qd.drafts)) if ("password" in d) d.password = "";
  $$("#qd-content input[type=password], #qd-content [data-k=password]").forEach((i) => { i.value = ""; });
}

$("#qd-type").addEventListener("click", (e) => {
  const b = e.target.closest("[data-qtype]");
  if (!b || qd.editing || b.dataset.qtype === qd.type) return;
  const first = !qd.drafts[b.dataset.qtype];
  setQrType(b.dataset.qtype);
  // Premier passage sur ce type pendant cette saisie : réglages de départ du type
  if (first) qrDesigner(qd.type).setConfig({ ...(QR_TYPES[qd.type].defaults || {}) });
});

$("#qd-content").addEventListener("input", (e) => {
  qd.dirty = true;
  if (e.target.dataset.k === "paste") {
    // Position : coordonnées extraites d'un texte ou d'un lien de carte
    const c = parseCoords(e.target.value);
    const hint = $('#qd-content [data-hint="paste"]');
    if (c) {
      $("#qd-content [data-k=lat]").value = c.lat;
      $("#qd-content [data-k=lng]").value = c.lng;
      hint.textContent = `Coordonnées reconnues : ${c.lat}, ${c.lng}`;
      hint.dataset.state = "ok";
    } else {
      hint.textContent = e.target.value.trim() ? "Aucune coordonnée reconnue dans ce texte." : QR_TYPES.geo.fields[0].hint;
      hint.dataset.state = e.target.value.trim() ? "bad" : "";
    }
  }
  syncQrSoon();
});

$("#qd-content").addEventListener("change", (e) => {
  qd.dirty = true;
  if (e.target.dataset.k === "allDay") {
    // Passage date ↔ date et heure : on garde le jour saisi
    const d = readQrFields();
    for (const k of ["start", "end"]) {
      const v = String(d[k] || "");
      if (!v) continue;
      d[k] = d.allDay ? v.slice(0, 10) : (v.length === 10 ? `${v}T${k === "start" ? "09:00" : "10:00"}` : v);
    }
    renderQrFields();
  }
  syncQr();
});

$("#qd-content").addEventListener("click", (e) => {
  const rv = e.target.closest("[data-reveal]");
  if (rv) {
    const input = $("#" + rv.dataset.reveal);
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    rv.setAttribute("aria-pressed", String(show));
    rv.textContent = show ? "Masquer" : "Afficher";
    return;
  }
  const act = e.target.closest("[data-action=locate]");
  if (act) {
    const hint = $('#qd-content [data-hint="locate"]');
    if (!navigator.geolocation) { hint.textContent = "Localisation indisponible dans ce navigateur."; hint.dataset.state = "bad"; return; }
    act.disabled = true;
    hint.textContent = "Localisation en cours…";
    hint.dataset.state = "";
    navigator.geolocation.getCurrentPosition((pos) => {
      act.disabled = false;
      const r = (n) => String(Math.round(n * 1e6) / 1e6);
      $("#qd-content [data-k=lat]").value = r(pos.coords.latitude);
      $("#qd-content [data-k=lng]").value = r(pos.coords.longitude);
      hint.textContent = `Position trouvée, précision d’environ ${Math.round(pos.coords.accuracy)} m.`;
      hint.dataset.state = "ok";
      qd.dirty = true;
      syncQr();
    }, (err) => {
      act.disabled = false;
      hint.textContent = err.code === 1 ? "Accès à la position refusé." : "Position introuvable, réessayez ou saisissez les coordonnées.";
      hint.dataset.state = "bad";
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }
});

$("#qr-form").addEventListener("input", (e) => { if (!e.target.closest("#qd-content")) qd.dirty = true; });
$("#qd-designers").addEventListener("click", (e) => {
  if (e.target.closest("[role=radio], [data-preset], [data-act=logo-remove]")) qd.dirty = true;
});

$("#qd-new-folder").addEventListener("click", async () => {
  const f = await promptNewFolder($("#qd-folder").value || null);
  if (!f) return;
  $("#qd-folder").value = f.id;
  qd.dirty = true;
});

$("#qd-print-btn").addEventListener("click", () => {
  const render = qrDesigner("wifi").getRender();
  if (!qd.valid || !render) { toast("Complétez le nom du réseau et la clé.", "error"); return; }
  printWifiCard(render.svg, qdData(), { showPassword: $("#qd-print-pwd").checked });
});

$("#qd-file").addEventListener("click", () => {
  const t = QR_TYPES[qd.type];
  if (!t.file || !qd.valid) return;
  const text = t.file.build(qdData(), qd.editing?.id);
  downloadBlob(new Blob([text], { type: `${t.file.mime};charset=utf-8` }), `${t.filename(qdData())}.${t.file.ext}`);
});

async function closeQrEditor() {
  if (qd.dirty) {
    const ok = await ask({ title: "Fermer sans enregistrer ?", text: "Vos modifications seront perdues.", ok: "Fermer sans enregistrer", danger: true });
    if (!ok) return;
  }
  forgetQrSecrets();
  qd.dialog.close();
}
$$("#qr-dialog [data-close]").forEach((b) => b.addEventListener("click", closeQrEditor));
qd.dialog.addEventListener("cancel", (e) => { e.preventDefault(); closeQrEditor(); });
qd.dialog.addEventListener("close", forgetQrSecrets);

$("#qr-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const t = QR_TYPES[qd.type];
  const d = readQrFields();
  const { errors } = t.validate(d);
  const ok = t.savable ? t.savable(errors) : !Object.keys(errors).length;
  if (!ok) {
    qd.showAll = true;
    syncQr();
    const key = Object.keys(errors)[0];
    toast(errors[key], "error");
    $(`#qd-content [data-k="${key}"]`)?.focus();
    return;
  }
  const btn = $("#qd-save");
  btn.disabled = true;
  try {
    const id = await saveQrCode(state.user.uid, {
      id: qd.editing?.id || null,
      type: qd.type,
      title: $("#qd-name").value.trim(),
      notes: $("#qd-notes").value.trim(),
      folderId: $("#qd-folder").value || null,
      tags: $("#qd-tags").value.split(",").map((x) => x.trim().replace(/^#/, "")).filter(Boolean),
      data: d,
      qr: qrDesigner(qd.type).getConfig(),
    });
    const created = !qd.editing;
    qd.editing = { id, title: $("#qd-name").value.trim() };
    qd.dirty = false;
    updateQrHeader();
    toast(qd.type === "wifi" && d.password
      ? (created ? "QR code créé. La clé n’est pas enregistrée : exportez ou imprimez avant de fermer." : "Enregistré. La clé n’est pas enregistrée.")
      : (created ? "QR code créé." : "QR code enregistré."));
  } catch (err) {
    toast(err.message || "Enregistrement impossible.", "error");
  } finally {
    btn.disabled = false;
  }
});

$("#qd-delete").addEventListener("click", async () => {
  const it = qd.editing && state.qrs.find((q) => q.id === qd.editing.id);
  if (!it) return;
  if (await removeItems([it])) {
    qd.dirty = false;
    forgetQrSecrets();
    qd.dialog.close();
  }
});

// Retour arrière depuis le cache du navigateur : aucune clé ne doit réapparaître.
window.addEventListener("pagehide", forgetQrSecrets);

// ---------------------------------------------------------------- statistiques globales
async function loadGlobalStats() {
  const body = $("#stats-body");
  if (!state.user) return;
  const days = Number($("#stats-period").value);
  body.innerHTML = `<p class="muted">Chargement…</p>`;
  const totalClicks = state.links.reduce((s, l) => s + l.clickCount, 0);
  const totalScans = state.links.reduce((s, l) => s + l.scanCount, 0);
  try {
    const clicks = await fetchRecentClicks(state.user.uid, days);
    const agg = aggregate(clicks, days);
    const byCode = Object.entries(agg.codes).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const allTime = [...state.links].sort((a, b) => (b.clickCount + b.scanCount) - (a.clickCount + a.scanCount)).slice(0, 10);
    const topList = (rows) => rows.length ? `<ol class="top">${rows.map(([code, n]) => {
      const l = state.links.find((x) => x.code === code);
      return `<li><button type="button" class="linkish" data-open-stats="${escapeHtml(code)}">${escapeHtml(l?.title || code)}</button><span class="muted">/${escapeHtml(code)}</span><b>${n}</b></li>`;
    }).join("")}</ol>` : `<p class="muted">Pas encore de données.</p>`;
    body.innerHTML = `
      <dl class="kv">
        <div><dt>Liens</dt><dd>${state.links.length}</dd></div>
        <div><dt>Clics (total)</dt><dd class="c-link">${totalClicks}</dd></div>
        <div><dt>Scans (total)</dt><dd class="c-qr">${totalScans}</dd></div>
        <div><dt>Sur ${days} jours</dt><dd>${agg.total}</dd></div>
      </dl>
      ${dailyChartSvg(agg.buckets)}
      <div class="stats-grid">
        <section><h3>Les plus utilisés sur ${days} jours</h3>${topList(byCode)}</section>
        <section><h3>Les plus utilisés depuis la création</h3>${topList(allTime.filter((l) => l.clickCount + l.scanCount > 0).map((l) => [l.code, l.clickCount + l.scanCount]))}</section>
        <section><h3>Appareils</h3>${breakdownHtml(agg.devices, { labels: DEVICE_LABELS })}</section>
        <section><h3>Clics ou scans</h3>${breakdownHtml(agg.sources, { labels: SOURCE_LABELS })}</section>
        <section><h3>Provenance</h3>${breakdownHtml(agg.referrers, { limit: 8 })}</section>
      </div>
      ${detailsHtml(agg)}
      ${clicks.length >= 5000 ? `<p class="hint">Calculé sur les 5 000 utilisations les plus récentes.</p>` : ""}`;
  } catch (err) {
    onDataError(err);
    body.innerHTML = `<p class="error">Statistiques indisponibles. ${err.code === "failed-precondition" ? "Déployez l’index Firestore (firestore.indexes.json) puis réessayez." : escapeHtml(err.message)}</p>`;
  }
}
$("#stats-period").addEventListener("change", loadGlobalStats);
$("#btn-stats-refresh").addEventListener("click", loadGlobalStats);
$("#stats-body").addEventListener("click", (e) => {
  const b = e.target.closest("[data-open-stats]");
  if (!b) return;
  const l = state.links.find((x) => x.code === b.dataset.openStats);
  if (l) openLinkEditor(l, "stats");
});

// Raccourcis clavier : « / » pour rechercher, « n » pour créer (lien court ou QR code)
document.addEventListener("keydown", (e) => {
  if (!state.user || document.querySelector("dialog[open]")) return;
  if (e.target.closest("input, textarea, select")) return;
  if (e.key === "/") { e.preventDefault(); if (state.view !== "links") setView("links"); $("#search").focus(); }
  if (e.key === "n") { e.preventDefault(); if (state.view !== "links") setView("links"); toggleNewMenu(true); }
});

// ---------------------------------------------------------------- glisser-déposer
// Implémenté avec les Pointer Events (souris, doigt, stylet) plutôt qu'avec le glisser-déposer HTML,
// qui ne fonctionne pas au doigt sur mobile.
//  - Souris : on attrape la ligne d'un lien n'importe où (hors boutons et champs), ou un dossier de la barre latérale.
//  - Doigt : on attrape la poignée ⠿ de la ligne ; la barre latérale s'ouvre pour afficher les dossiers.
//  - Si le lien attrapé fait partie de la sélection, toute la sélection est déplacée.
//  - Survoler un dossier replié l'ouvre ; approcher du haut ou du bas de la barre latérale la fait défiler.
//  - Échap annule. Au clavier, « Déplacer vers… » (sélection) et l'éditeur de lien restent disponibles.
const desktopMq = window.matchMedia("(min-width: 861px)");
const NOT_A_HANDLE = "button, a, input, select, textarea, label, [contenteditable]";

$("#link-list").addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || !e.isPrimary) return;
  const row = e.target.closest("[data-key]");
  if (!row) return;
  const grip = e.target.closest("[data-grip]");
  if (!grip && (e.pointerType !== "mouse" || e.target.closest(NOT_A_HANDLE))) return;
  dnd.pending = { kind: "links", id: row.dataset.key, x: e.clientX, y: e.clientY, pointerId: e.pointerId, touch: e.pointerType !== "mouse" };
});

$("#folder-list").addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || !e.isPrimary || e.pointerType !== "mouse") return;
  const item = e.target.closest("[data-drag-folder]");
  if (!item) return;
  dnd.pending = { kind: "folder", id: item.dataset.dragFolder, x: e.clientX, y: e.clientY, pointerId: e.pointerId };
});

document.addEventListener("pointermove", (e) => {
  const p = dnd.pending;
  if (!p || e.pointerId !== p.pointerId) return;
  if (!dnd.active) {
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
    dragStart();
  }
  e.preventDefault();
  dragMove(e.clientX, e.clientY);
});

document.addEventListener("pointerup", (e) => {
  if (!dnd.pending || e.pointerId !== dnd.pending.pointerId) return;
  if (dnd.active) {
    const target = dnd.targetId;
    dragEnd();
    // Le clic qui suit le relâchement ne doit pas ouvrir le dossier ni la ligne
    dnd.justDropped = true;
    setTimeout(() => { dnd.justDropped = false; }, 0);
    if (target) dropOn(target);
  } else {
    dnd.pending = null;
  }
});
document.addEventListener("pointercancel", () => { if (dnd.active) dragEnd(); dnd.pending = null; });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && dnd.active) { e.preventDefault(); dragEnd(); toast("Déplacement annulé."); }
});
// Empêche la sélection de texte et le menu contextuel pendant le glisser
document.addEventListener("selectstart", (e) => { if (dnd.active) e.preventDefault(); });
document.addEventListener("contextmenu", (e) => { if (dnd.active || e.target.closest?.("[data-grip]")) e.preventDefault(); });

function dragStart() {
  const p = dnd.pending;
  dnd.active = true;
  dnd.kind = p.kind;
  if (p.kind === "links") {
    dnd.ids = state.selected.has(p.id) && state.selected.size > 1 ? [...state.selected] : [p.id];
  } else {
    dnd.ids = [p.id];
  }
  window.getSelection?.().removeAllRanges();
  document.body.classList.add("is-dragging");
  for (const id of dnd.ids) {
    const sel = dnd.kind === "links" ? `[data-key="${CSS.escape(id)}"]` : `[data-drag-folder="${CSS.escape(id)}"]`;
    $(sel)?.classList.add("is-dragged");
  }
  const g = document.createElement("div");
  g.className = "drag-ghost";
  g.setAttribute("aria-hidden", "true");
  g.textContent = dnd.kind === "folder"
    ? `Dossier « ${tree.byId.get(p.id)?.name || ""} »`
    : dnd.ids.length > 1 ? `${dnd.ids.length} éléments` : (itemByKey(p.id) ? itemName(itemByKey(p.id)) : p.id);
  document.body.appendChild(g);
  dnd.ghost = g;
  // Mobile : la barre latérale est masquée, on l'ouvre pour montrer les dossiers
  if (!desktopMq.matches && !$("#sidebar").classList.contains("open")) {
    openSidebar();
    dnd.openedSidebar = true;
  }
  autoScroll();
}

function canDropOn(id) {
  if (dnd.kind === "links") {
    if (id === "all") return false;
    const folderId = id === "none" ? null : id;
    if (folderId && !tree.byId.has(folderId)) return false;
    // Inutile de surligner un dossier qui contient déjà tous les liens déplacés
    return dnd.ids.some((key) => {
      const l = itemByKey(key);
      return l && (folderOf(l)?.id || null) !== folderId;
    });
  }
  const src = dnd.ids[0];
  const parentId = id === "all" || id === "none" ? null : id;
  if ((tree.parentOf(src) || null) === parentId) return false;
  return !placementError(src, parentId);
}

function dragMove(x, y) {
  if (!dnd.active) return;
  dnd.lastX = x;
  dnd.lastY = y;
  // Au doigt, l'étiquette passe au-dessus du doigt pour rester visible
  dnd.ghost.style.transform = dnd.pending?.touch ? `translate(${x - 20}px, ${y - 56}px)` : `translate(${x + 14}px, ${y + 16}px)`;

  const el = document.elementFromPoint(x, y);
  const target = el?.closest("[data-drop]");
  const id = target && canDropOn(target.dataset.drop) ? target.dataset.drop : null;
  $$(".drop-over").forEach((n) => n.classList.remove("drop-over"));
  if (id) $$(`[data-drop="${CSS.escape(id)}"]`).forEach((n) => n.classList.add("drop-over"));
  dnd.ghost.classList.toggle("can-drop", !!id);
  dnd.targetId = id;

  // Ouvre un dossier replié après un court survol
  const collapsedHit = id && state.collapsed.has(id) && tree.children(id).length ? id : null;
  if (collapsedHit !== dnd.expandId) {
    clearTimeout(dnd.expandTimer);
    dnd.expandId = collapsedHit;
    if (collapsedHit) {
      dnd.expandTimer = setTimeout(() => {
        state.collapsed.delete(collapsedHit);
        saveCollapsed();
        renderSidebar();
      }, 650);
    }
  }

  // Défilement de la barre latérale près de ses bords
  const r = $("#sidebar").getBoundingClientRect();
  const inSide = x >= r.left && x <= r.right && $("#sidebar").checkVisibility?.() !== false;
  dnd.scrollDir = !inSide ? 0 : y < r.top + 56 ? -1 : y > r.bottom - 56 ? 1 : 0;
}

function autoScroll() {
  if (!dnd.active) return;
  if (dnd.scrollDir) {
    $("#sidebar").scrollTop += dnd.scrollDir * 8;
    dragMove(dnd.lastX, dnd.lastY);
  }
  dnd.raf = requestAnimationFrame(autoScroll);
}

function dragEnd() {
  cancelAnimationFrame(dnd.raf);
  clearTimeout(dnd.expandTimer);
  dnd.ghost?.remove();
  $$(".drop-over, .is-dragged").forEach((n) => n.classList.remove("drop-over", "is-dragged"));
  document.body.classList.remove("is-dragging");
  if (dnd.openedSidebar) closeSidebar();
  Object.assign(dnd, { pending: null, active: false, ghost: null, targetId: null, expandId: null, openedSidebar: false, scrollDir: 0 });
}

async function dropOn(id) {
  const ids = dnd.ids;
  if (dnd.kind === "folder") {
    await moveFolder(ids[0], id === "all" || id === "none" ? null : id);
    return;
  }
  const folderId = id === "none" ? null : id;
  const list = allItems().filter((l) => ids.includes(l.key) && (folderOf(l)?.id || null) !== folderId);
  if (!list.length) return;
  try {
    await bulkMeta(list, { folderId });
    const where = folderId ? `« ${tree.path(folderId)} »` : "« Sans dossier »";
    toast(list.length === 1 ? `Élément déplacé dans ${where}.` : `${list.length} éléments déplacés dans ${where}.`);
  } catch (err) {
    toast(err.message, "error");
  }
}
