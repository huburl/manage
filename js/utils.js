// Fonctions utilitaires partagées entre le gestionnaire (« manage ») et le lecteur (« - »).
// FICHIER PARTAGÉ : il doit être identique dans les deux dépôts.
import { appSettings } from "./firebase-config.js";

// Alphabet sans caractères ambigus (0/O, 1/l/I)
const ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// Codes impossibles : ils entreraient en conflit avec les pages et dossiers du site
export const RESERVED_CODES = new Set([
  "index", "go", "bio", "css", "js", "icons", "api", "app", "admin", "login",
  "logout", "404", "manifest", "favicon", "robots", "sitemap", "static", "assets", "embed",
]);

// Adresses publiques des pages de liens : /@slug
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
export const RESERVED_SLUGS = new Set(["admin", "app", "urlhub", "support", "aide", "help", "api", "login", "www"]);

/** Transforme un titre en slug : « Café du Port ! » → « cafe-du-port ». */
export function slugify(text) {
  return String(text || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 40).replace(/-+$/g, "");
}

export const CODE_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;

export function randomCode(length = appSettings.codeLength || 6) {
  const len = Math.max(5, Math.min(10, Number(length) || 6));
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

export function randomId(len = 20) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Identifiant du document secret d'un lien protégé : dépend du code et du mot de passe. */
export function secretIdFor(code, password) {
  return sha256Hex(`urlhub|${code}|${password}`);
}

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

/** Ajoute https:// si besoin et vérifie le protocole. Renvoie null si invalide. */
export function normalizeUrl(input) {
  let s = String(input || "").trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = "https://" + s;
  try {
    const u = new URL(s);
    if (!["http:", "https:", "mailto:", "tel:", "sms:"].includes(u.protocol)) return null;
    if ((u.protocol === "http:" || u.protocol === "https:") && !u.hostname.includes(".") && u.hostname !== "localhost") return null;
    return u.href.length <= 2048 ? u.href : null;
  } catch {
    return null;
  }
}

export function isSafeUrl(url) {
  try {
    return ["http:", "https:", "mailto:", "tel:", "sms:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

export function hostOf(url) {
  try {
    const u = new URL(url);
    return u.hostname || u.protocol.replace(":", "");
  } catch {
    return "";
  }
}

/** Racine du LECTEUR (liens courts, pages /@nom). Réglée dans firebase-config.js. */
export function siteBase() {
  if (appSettings.shortBaseUrl) return appSettings.shortBaseUrl.replace(/\/+$/, "");
  const path = location.pathname.replace(/\/[^/]*$/, "");
  return location.origin + path;
}

export function shortUrl(code) {
  return `${siteBase()}/${code}`;
}

/** URL encodée dans les QR codes : le paramètre q=1 permet de compter les scans à part. */
export function qrUrl(code) {
  return `${shortUrl(code)}?q=1`;
}

/** Adresse publique d'une page de liens : /@slug si elle en a une, sinon /?id=… (lecteur) */
export function bioUrl(bioOrId) {
  const bio = typeof bioOrId === "string" ? { id: bioOrId } : bioOrId || {};
  if (bio.slug) return `${siteBase()}/@${bio.slug}`;
  return `${siteBase()}/?id=${encodeURIComponent(bio.id || "")}`;
}

/** Adresse de la version intégrable (iframe) d'une page de liens. */
export function bioEmbedUrl(bio, { newTab = true, transparent = false } = {}) {
  const qs = new URLSearchParams();
  if (!bio.slug) qs.set("id", bio.id);
  qs.set("embed", "1");
  if (!newTab) qs.set("target", "top");
  if (transparent) qs.set("bg", "0");
  return `${siteBase()}/${bio.slug ? "@" + bio.slug : ""}?${qs}`;
}

export function deviceType() {
  const w = Math.min(screen.width, screen.height);
  const touch = matchMedia("(pointer: coarse)").matches;
  if (touch && w < 600) return "mobile";
  if (touch && w < 1100) return "tablette";
  return "ordinateur";
}

export function toDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v.toDate === "function") return v.toDate();
  if (typeof v.seconds === "number") return new Date(v.seconds * 1000);
  const d = new Date(v);
  return isNaN(d) ? null : d;
}

const dtf = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const df = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" });
export const formatDateTime = (v) => (toDate(v) ? dtf.format(toDate(v)) : "—");
export const formatDate = (v) => (toDate(v) ? df.format(toDate(v)) : "—");

export function relativeTime(v) {
  const d = toDate(v);
  if (!d) return "jamais";
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
  if (Math.abs(s) < 60) return "à l’instant";
  if (Math.abs(s) < 3600) return rtf.format(-Math.round(s / 60), "minute");
  if (Math.abs(s) < 86400) return rtf.format(-Math.round(s / 3600), "hour");
  if (Math.abs(s) < 2592000) return rtf.format(-Math.round(s / 86400), "day");
  return formatDate(d);
}

/** Valeur pour un <input type="datetime-local"> */
export function toLocalInput(v) {
  const d = toDate(v);
  if (!d) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

let toastTimer;
export function toast(message, kind = "info") {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.dataset.kind = kind;
  // Couche supérieure (popover) pour rester visible au-dessus des fenêtres modales
  if (typeof el.showPopover === "function") {
    el.setAttribute("popover", "manual");
    try { el.hidePopover(); } catch { /* déjà masqué */ }
    try { el.showPopover(); } catch { /* ignoré */ }
  }
  requestAnimationFrame(() => el.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), kind === "error" ? 5000 : 2800);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Réduit une image (logo, avatar) et la renvoie en data URL. Les SVG sont gardés tels quels. */
export async function imageFileToDataUrl(file, maxSide = 256) {
  if (!file || !file.type.startsWith("image/")) throw new Error("Choisissez un fichier image.");
  if (file.type === "image/svg+xml") {
    if (file.size > 60_000) throw new Error("Ce SVG dépasse 60 Ko.");
    return await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(new Error("Lecture impossible."));
      r.readAsDataURL(file);
    });
  }
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d").drawImage(bmp, 0, 0, w, h);
  return canvas.toDataURL("image/png");
}

/** Contraste WCAG entre deux couleurs hexadécimales */
export function contrastRatio(a, b) {
  const lum = (hex) => {
    const m = String(hex).replace("#", "");
    const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
    const rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
    const lin = rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

export function luminance(hex) {
  return contrastRatio(hex, "#000000");
}
