// QR codes Wi-Fi : contenu au format « WIFI:… » (reconnu par l'appareil photo d'iOS et d'Android),
// vérifications et affichette à imprimer.
//
// Confidentialité : le nom du réseau et la clé ne quittent jamais le navigateur. Rien n'est envoyé
// à Firestore ni gardé sur l'appareil ; le QR est généré localement et oublié à la fermeture de l'onglet.

export const WIFI_SECURITY = [
  ["WPA", "WPA / WPA2 / WPA3"],
  ["WEP", "WEP (ancien)"],
  ["nopass", "Aucune (réseau ouvert)"],
];

export const EMPTY_WIFI = Object.freeze({ ssid: "", security: "WPA", password: "", hidden: false });

/** Échappe les caractères réservés du format WIFI: (\ ; , : "). */
function esc(value) {
  return String(value ?? "").replace(/([\\;,:"])/g, "\\$1");
}

const byteLength = (s) => new TextEncoder().encode(String(s ?? "")).length;
const isHex = (s) => /^[0-9a-f]+$/i.test(s);

/** Texte encodé dans le QR code. */
export function wifiPayload(w) {
  const sec = w.security === "nopass" ? "nopass" : w.security;
  let out = `WIFI:T:${sec};S:${esc(w.ssid)};`;
  if (sec !== "nopass") out += `P:${esc(w.password)};`;
  if (w.hidden) out += "H:true;";
  return out + ";";
}

/** Même texte, avec la clé masquée : c'est cette version qui s'affiche à l'écran. */
export function maskedWifiPayload(w) {
  if (w.security === "nopass" || !w.password) return wifiPayload(w);
  return wifiPayload({ ...w, password: "•".repeat(Math.min(12, w.password.length)) });
}

/**
 * Vérifie les champs. Renvoie { errors: { ssid?, password? }, warnings: [] }.
 * Les erreurs empêchent la génération, les avertissements non.
 */
export function validateWifi(w) {
  const errors = {};
  const warnings = [];
  const ssid = String(w.ssid ?? "");
  const pwd = String(w.password ?? "");

  if (!ssid) errors.ssid = "Indiquez le nom du réseau (SSID).";
  else if (byteLength(ssid) > 32) errors.ssid = "32 octets au plus : raccourcissez le nom (les accents et emojis comptent double ou plus).";
  else if (ssid !== ssid.trim()) warnings.push("Le nom du réseau commence ou finit par une espace : vérifiez qu’elle existe vraiment.");

  if (w.security === "WPA") {
    if (!pwd) errors.password = "Indiquez la clé du réseau.";
    else if (pwd.length === 64 && !isHex(pwd)) errors.password = "Une clé de 64 caractères doit être en hexadécimal (0-9, a-f).";
    else if (pwd.length < 8 || pwd.length > 64) errors.password = "Une clé WPA compte de 8 à 63 caractères.";
    else if (/[^\x20-\x7e]/.test(pwd)) warnings.push("La clé contient des caractères hors ASCII : certains appareils ne la liront pas correctement.");
  } else if (w.security === "WEP") {
    const okLen = [5, 13].includes(pwd.length) || ([10, 26].includes(pwd.length) && isHex(pwd));
    if (!pwd) errors.password = "Indiquez la clé du réseau.";
    else if (!okLen) errors.password = "Une clé WEP compte 5 ou 13 caractères, ou 10 ou 26 caractères hexadécimaux.";
    warnings.push("WEP n’est plus sûr : passez la box ou le point d’accès en WPA2 ou WPA3 si possible.");
  } else if (w.security === "nopass") {
    warnings.push("Réseau ouvert : le trafic n’est pas chiffré.");
  }
  if (w.hidden) warnings.push("Réseau masqué : certains téléphones mettent plus longtemps à s’y connecter.");
  return { errors, warnings };
}

/** Nom de fichier sûr à partir du SSID. */
export function wifiFilename(w) {
  const base = String(w.ssid || "reseau")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 40);
  return `wifi-${base || "reseau"}`;
}

const html = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

/**
 * Imprime une affichette A5 (QR + nom du réseau, clé en clair seulement si demandé).
 * Passe par un cadre caché : pas de fenêtre surgissante, rien n'est enregistré.
 */
export function printWifiCard(svg, w, { showPassword = false, title = "Wi-Fi" } = {}) {
  const pwdLine = showPassword && w.security !== "nopass" && w.password
    ? `<div class="row"><span>Mot de passe</span><strong class="mono">${html(w.password)}</strong></div>` : "";
  const doc = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${html(title)}</title>
<style>
  @page { size: A5 portrait; margin: 14mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; color: #17183b; font-family: "Archivo", system-ui, sans-serif; }
  main { display: grid; justify-items: center; gap: 7mm; text-align: center; padding-top: 4mm; }
  h1 { font-size: 26pt; margin: 0; font-stretch: 125%; letter-spacing: -0.01em; }
  p.lead { margin: 0; font-size: 12pt; color: #4a4c74; }
  .qr svg { width: 92mm; height: auto; display: block; }
  .info { width: 100%; max-width: 110mm; display: grid; gap: 2.5mm; }
  .row { display: flex; justify-content: space-between; gap: 6mm; border-top: 0.3mm solid #d9dbee; padding-top: 2.5mm; font-size: 12pt; text-align: left; }
  .row span { color: #4a4c74; }
  .row strong { overflow-wrap: anywhere; text-align: right; }
  .mono { font-family: "IBM Plex Mono", ui-monospace, monospace; }
</style></head><body><main>
  <h1>${html(title)}</h1>
  <p class="lead">Ouvrez l’appareil photo et visez le code pour rejoindre le réseau.</p>
  <div class="qr">${svg}</div>
  <div class="info">
    <div class="row"><span>Réseau</span><strong>${html(w.ssid)}</strong></div>
    ${pwdLine}
  </div>
</main></body></html>`;

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const cleanup = () => setTimeout(() => frame.remove(), 1000);
  frame.addEventListener("load", () => {
    const win = frame.contentWindow;
    win.addEventListener("afterprint", cleanup, { once: true });
    win.focus();
    win.print();
    // Safari ne déclenche pas toujours afterprint : on nettoie quand même.
    setTimeout(cleanup, 60000);
  }, { once: true });
  frame.srcdoc = doc;
}
