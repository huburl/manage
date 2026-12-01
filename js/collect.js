// Collecte détaillée des visites (appareil, localisation, IP, position précise).
//
// Principes (RGPD / recommandations CNIL) :
//  - désactivée par défaut, activée option par option sur chaque lien par son propriétaire ;
//  - rien n'est lu ni envoyé avant le consentement explicite du visiteur ;
//  - refuser ne bloque jamais la redirection (seule la statistique de base est enregistrée) ;
//  - l'adresse IP n'est jamais stockée en entier : dernier octet IPv4 à 0, IPv6 réduite à /48 ;
//  - la position précise est arrondie à ~1 km et passe par l'autorisation du navigateur ;
//  - les règles Firestore refusent tout champ détaillé non activé ou sans consentement.
import { appSettings } from "./firebase-config.js";

export const COLLECT_KEYS = ["device", "geo", "ip", "gps"];

export const COLLECT_LABELS = {
  device: "le système, le navigateur, la langue et la taille d’écran de votre appareil",
  geo: "votre localisation approximative (pays, région, ville), déduite de votre adresse IP",
  ip: "votre adresse IP tronquée (la dernière partie est effacée)",
  gps: "votre position, arrondie à environ 1 km (votre navigateur vous la demandera)",
};

export function normalizeCollect(c) {
  const out = {};
  for (const k of COLLECT_KEYS) out[k] = !!(c && c[k]);
  return out;
}

export const collectEnabled = (c) => COLLECT_KEYS.some((k) => c && c[k]);

// ------------------------------------------------------------------ consentement mémorisé
const STORE_KEY = "urlhub-consent";
const CONSENT_DAYS = 180; // durée de validité d'un choix (6 mois, recommandation CNIL)

/** Choix mémorisé couvrant toutes les options demandées, ou null s'il faut redemander. */
export function storedChoice(collect) {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (!raw || Date.now() - raw.at > CONSENT_DAYS * 86400000) return null;
    const asked = COLLECT_KEYS.filter((k) => collect[k]);
    if (raw.value === "denied") return "denied";
    if (asked.every((k) => raw.scope?.includes(k))) return "granted";
    return null; // nouvelle option demandée : on redemande
  } catch {
    return null;
  }
}

export function rememberChoice(value, collect) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      value, at: Date.now(), scope: COLLECT_KEYS.filter((k) => collect[k]),
    }));
  } catch { /* stockage indisponible : on redemandera */ }
}

// ------------------------------------------------------------------ lecture de l'appareil
export function parseUserAgent(ua = navigator.userAgent) {
  const os =
    /Windows NT/i.test(ua) ? "Windows"
    : /iPad|Macintosh(?=.*Mobile)/i.test(ua) ? "iPadOS"
    : /iPhone|iPod/i.test(ua) ? "iOS"
    : /Android/i.test(ua) ? "Android"
    : /CrOS/i.test(ua) ? "ChromeOS"
    : /Mac OS X|Macintosh/i.test(ua) ? "macOS"
    : /Linux/i.test(ua) ? "Linux"
    : "Autre";
  const browser =
    /SamsungBrowser/i.test(ua) ? "Samsung Internet"
    : /Edg\//i.test(ua) ? "Edge"
    : /OPR\/|Opera/i.test(ua) ? "Opera"
    : /Firefox\/|FxiOS/i.test(ua) ? "Firefox"
    : /Chrome\/|CriOS/i.test(ua) ? "Chrome"
    : /Safari\//i.test(ua) ? "Safari"
    : "Autre";
  return { os, browser };
}

function deviceDetails() {
  const { os, browser } = parseUserAgent();
  let tz = "";
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* ignoré */ }
  return {
    os,
    browser,
    lang: String(navigator.language || "").slice(0, 20),
    // Arrondi à 10 px pour limiter l'empreinte de l'appareil
    screen: `${Math.round(screen.width / 10) * 10}x${Math.round(screen.height / 10) * 10}`,
    tz: tz.slice(0, 60),
  };
}

/** IPv4 : a.b.c.0 ; IPv6 : 3 premiers groupes + « :: » (préfixe /48). */
export function truncateIp(ip) {
  const s = String(ip || "").trim().toLowerCase();
  const v4 = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0`;
  if (s.includes(":")) {
    const groups = s.split("::")[0].split(":").filter(Boolean);
    const head = [...groups, "0", "0", "0"].slice(0, 3).map((g) => g.replace(/^0+(?=.)/, ""));
    return `${head.join(":")}::`;
  }
  return null;
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((r) => setTimeout(() => r(null), ms))]);
}

async function ipLookup(ms = 1800) {
  if (!appSettings.geoEndpoint) return null;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const res = await fetch(appSettings.geoEndpoint, { signal: ac.signal, credentials: "omit", referrerPolicy: "no-referrer" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function preciseLocation(ms = 8000) {
  if (!("geolocation" in navigator)) return Promise.resolve(null);
  return withTimeout(new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({
        // 2 décimales ≈ 1,1 km : suffisant pour une statistique, pas pour retrouver une adresse
        lat: Math.round(p.coords.latitude * 100) / 100,
        lng: Math.round(p.coords.longitude * 100) / 100,
      }),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 600000, timeout: ms },
    );
  }), ms + 500);
}

const clip = (v, n) => (v == null || v === "" ? null : String(v).slice(0, n));

/**
 * Lit les informations autorisées (après consentement). Renvoie un objet de champs
 * prêts à enregistrer ; les options désactivées ne sont jamais lues.
 */
export async function gatherDetails(collect) {
  const out = {};
  const jobs = [];
  if (collect.device) Object.assign(out, deviceDetails());
  if (collect.geo || collect.ip) {
    jobs.push(ipLookup().then((g) => {
      if (!g) return;
      if (collect.geo) {
        out.country = clip(g.country, 60);
        out.region = clip(g.region, 80);
        out.city = clip(g.city, 80);
      }
      if (collect.ip) out.ip = truncateIp(g.ip);
    }));
  }
  if (collect.gps) {
    jobs.push(preciseLocation().then((p) => { if (p) Object.assign(out, p); }));
  }
  await Promise.all(jobs);
  for (const k of Object.keys(out)) if (out[k] == null) delete out[k];
  return out;
}
