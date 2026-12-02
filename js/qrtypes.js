// QR codes « statiques » multi-usages : le contenu est encodé directement dans le code
// (pas de lien court, pas de statistiques). Chaque type décrit :
//  - ses champs (formulaire généré par app.js) ;
//  - validate(data) → { errors: { champ: message }, warnings: [] } ;
//  - payload(data)  → texte encodé dans le QR ;
//  - display(data)  → texte affiché sous l'aperçu (données sensibles masquées) ;
//  - summary(data)  → résumé d'une ligne pour la liste (et la recherche) ;
//  - stored(data)   → données enregistrées dans Firestore (la clé Wi-Fi n'y va jamais).
import {
  WIFI_SECURITY, EMPTY_WIFI, wifiPayload, maskedWifiPayload, validateWifi, wifiFilename,
} from "./wifi.js";

const str = (v) => String(v ?? "").trim();
const bytes = (s) => new TextEncoder().encode(String(s ?? "")).length;
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;

/** Nettoie un numéro : garde chiffres et « + » initial. */
export function cleanPhone(v) {
  const s = str(v);
  return (s.startsWith("+") ? "+" : "") + s.replace(/[^0-9]/g, "");
}
const phoneOk = (v) => /^\+?[0-9]{3,20}$/.test(cleanPhone(v));

/** Nom de fichier sûr. */
export function slugFile(prefix, text) {
  const base = String(text || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 40);
  return `${prefix}-${base || "qrcode"}`;
}

// Échappement des valeurs vCard / iCalendar (RFC 6350 / 5545)
const vesc = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");

/** Avertissement commun : contenu long = QR dense. */
function sizeWarnings(text, warnings) {
  const n = bytes(text);
  if (n > 1200) warnings.push(`Contenu long (${n} octets) : le QR code sera très dense. Raccourcissez les textes ou imprimez-le grand (8 cm et plus).`);
  else if (n > 600) warnings.push(`Contenu assez long (${n} octets) : imprimez le QR code à 4 cm au moins.`);
}

// ---------------------------------------------------------------- dates (événements)
const pad = (n) => String(n).padStart(2, "0");
function utcStamp(d) {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
}
function dayStamp(d) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}
/** « 2026-06-14T10:00 » ou « 2026-06-14 » → Date locale (ou null). */
function parseLocal(v, allDay) {
  const s = str(v);
  if (!s) return null;
  const d = new Date(allDay ? `${s.slice(0, 10)}T00:00` : s);
  return isNaN(d) ? null : d;
}
const fmtDay = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" });
const fmtDayTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });

function eventDates(e) {
  const allDay = !!e.allDay;
  const start = parseLocal(e.start, allDay);
  let end = parseLocal(e.end, allDay);
  if (start && !end) end = allDay ? new Date(start.getTime()) : new Date(start.getTime() + 3600000);
  return { allDay, start, end };
}

function veventLines(e, { full = false } = {}) {
  const { allDay, start, end } = eventDates(e);
  const lines = ["BEGIN:VEVENT"];
  if (full) {
    lines.push(`UID:${e.uid || Date.now() + "@urlhub"}`, `DTSTAMP:${utcStamp(new Date())}`);
  }
  lines.push(`SUMMARY:${vesc(str(e.title))}`);
  if (allDay) {
    // DTEND est exclusif : lendemain du dernier jour
    const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
    lines.push(`DTSTART;VALUE=DATE:${dayStamp(start)}`, `DTEND;VALUE=DATE:${dayStamp(last)}`);
  } else {
    lines.push(`DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(end)}`);
  }
  if (str(e.location)) lines.push(`LOCATION:${vesc(str(e.location))}`);
  if (str(e.description)) lines.push(`DESCRIPTION:${vesc(str(e.description))}`);
  if (str(e.url)) lines.push(`URL:${str(e.url)}`);
  lines.push("END:VEVENT");
  return lines;
}

// ---------------------------------------------------------------- vCard
function vcardName(c) {
  return [str(c.firstName), str(c.lastName)].filter(Boolean).join(" ");
}

function vcardText(c) {
  const fn = vcardName(c) || str(c.org);
  const L = ["BEGIN:VCARD", "VERSION:3.0", `N:${vesc(str(c.lastName))};${vesc(str(c.firstName))};;;`, `FN:${vesc(fn)}`];
  if (str(c.org)) L.push(`ORG:${vesc(str(c.org))}`);
  if (str(c.jobTitle)) L.push(`TITLE:${vesc(str(c.jobTitle))}`);
  if (str(c.mobile)) L.push(`TEL;TYPE=CELL:${cleanPhone(c.mobile)}`);
  if (str(c.phone)) L.push(`TEL;TYPE=WORK,VOICE:${cleanPhone(c.phone)}`);
  if (str(c.email)) L.push(`EMAIL;TYPE=INTERNET:${str(c.email)}`);
  if (str(c.url)) L.push(`URL:${str(c.url)}`);
  if ([c.street, c.city, c.zip, c.country].some(str)) {
    L.push(`ADR;TYPE=WORK:;;${vesc(str(c.street))};${vesc(str(c.city))};;${vesc(str(c.zip))};${vesc(str(c.country))}`);
  }
  if (str(c.note)) L.push(`NOTE:${vesc(str(c.note))}`);
  L.push("END:VCARD");
  return L.join("\r\n");
}

// ---------------------------------------------------------------- position
const GEO_FORMATS = [
  ["maps", "Lien de carte universel (Google Maps)"],
  ["apple", "Lien Apple Plans"],
  ["osm", "Lien OpenStreetMap"],
  ["geo", "Format geo: (applications de cartes Android)"],
];

const num = (v) => {
  const n = Number(String(v ?? "").trim().replace(",", "."));
  return String(v ?? "").trim() === "" || !isFinite(n) ? null : n;
};
const coord = (n) => String(Math.round(n * 1e6) / 1e6);

/** Extrait « lat, lng » d'un texte : coordonnées collées, lien Google Maps, Apple Plans, OSM, geo:. */
export function parseCoords(text) {
  let s = String(text || "");
  try { s = decodeURIComponent(s); } catch { /* texte brut */ }
  const pats = [
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,                     // google.com/maps/@lat,lng
    /[?&](?:q|ll|query|sll|daddr)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, // ?q=lat,lng
    /mlat=(-?\d{1,2}\.\d+)&mlon=(-?\d{1,3}\.\d+)/,                // OSM
    /(-?\d{1,2}(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:[.,]\d+)?)/,   // 48.8584, 2.2945
  ];
  for (const re of pats) {
    const m = s.match(re);
    if (!m) continue;
    const lat = Number(m[1].replace(",", ".")), lng = Number(m[2].replace(",", "."));
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat: coord(lat), lng: coord(lng) };
  }
  return null;
}

function geoText(g) {
  const lat = coord(num(g.lat)), lng = coord(num(g.lng));
  const label = str(g.label);
  switch (g.format) {
    case "apple": return `https://maps.apple.com/?ll=${lat},${lng}${label ? `&q=${encodeURIComponent(label)}` : ""}`;
    case "osm": return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
    case "geo": return `geo:${lat},${lng}?q=${lat},${lng}${label ? `(${encodeURIComponent(label)})` : ""}`;
    default: return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
}

// ---------------------------------------------------------------- définition des types
const ic = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export const TYPE_ICONS = {
  url: ic('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  bio: ic('<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
  wifi: ic('<path d="M2.5 9a14 14 0 0 1 19 0"/><path d="M5.5 12.5a9.5 9.5 0 0 1 13 0"/><path d="M8.7 16a5 5 0 0 1 6.6 0"/><path d="M12 19.5h.01"/>'),
  vcard: ic('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16a3.4 3.4 0 0 1 6.4 0M14 10h4M14 13.5h3"/>'),
  event: ic('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h3"/>'),
  email: ic('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5 12 13l8.5-6.5"/>'),
  sms: ic('<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-4.5 3.5V17H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M8 10h.01M12 10h.01M16 10h.01"/>'),
  geo: ic('<path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.3"/>'),
};

/** Libellés de tous les types de la liste, liens courts compris (ordre d'affichage des filtres). */
export const ITEM_TYPES = [
  ["url", "Liens courts", "Lien court"],
  ["bio", "Pages de liens", "Page de liens"],
  ["wifi", "Wi-Fi", "Wi-Fi"],
  ["vcard", "Contacts", "Contact (vCard)"],
  ["event", "Événements", "Événement (ICS)"],
  ["email", "E-mails", "E-mail"],
  ["sms", "SMS", "SMS"],
  ["geo", "Positions", "Position GPS"],
];
export const TYPE_LABEL = Object.fromEntries(ITEM_TYPES.map(([k, , one]) => [k, one]));
export const TYPE_PLURAL = Object.fromEntries(ITEM_TYPES.map(([k, many]) => [k, many]));

const secLabel = (v) => (WIFI_SECURITY.find(([k]) => k === v)?.[1] || v).replace(/ \(.*\)$/, "");

export const QR_TYPES = {
  wifi: {
    intro: "Vos visiteurs rejoignent le réseau en visant le code avec l’appareil photo, sans saisir la clé.",
    privacy: "La <strong>clé n’est jamais enregistrée</strong> : seuls le nom du réseau, la sécurité et le design sont gardés dans votre compte. Ressaisissez la clé pour afficher, exporter ou imprimer le code. Toute personne qui scanne le code peut lire la clé : réservez-le à un réseau invités.",
    empty: { ...EMPTY_WIFI },
    fields: [
      { key: "ssid", label: "Nom du réseau (SSID)", maxlength: 64, placeholder: "Ex. Accueil-Invités", hint: "Respectez exactement les majuscules et les espaces.", grow: 3 },
      { key: "security", label: "Sécurité", type: "select", options: WIFI_SECURITY, grow: 2 },
      { key: "password", label: "Clé du réseau", type: "secret", maxlength: 64, show: (d) => d.security !== "nopass", hint: "Jamais enregistrée : à ressaisir à chaque ouverture." },
      { key: "hidden", label: "Réseau masqué (SSID non diffusé)", type: "checkbox" },
    ],
    defaults: { ecc: "Q" },
    presets: { "Wi-Fi": { dotStyle: "rounded", eyeFrame: "rounded", eyeBall: "rounded", frame: "label-bottom", frameColor: "#2b2fd1", frameText: "Wi-Fi : scannez-moi" } },
    validate: (d) => validateWifi(d),
    // La clé manque à la réouverture : on peut enregistrer sans elle
    savable: (errors) => !errors.ssid,
    payload: wifiPayload,
    display: maskedWifiPayload,
    filename: wifiFilename,
    summary: (d) => [str(d.ssid), secLabel(d.security), d.hidden ? "masqué" : ""].filter(Boolean).join(" · "),
    defaultTitle: (d) => (str(d.ssid) ? `Wi-Fi ${str(d.ssid)}` : ""),
    stored: (d) => ({ ssid: String(d.ssid || "").slice(0, 64), security: d.security || "WPA", hidden: !!d.hidden }),
    searchText: (d) => str(d.ssid),
  },

  vcard: {
    intro: "Un scan propose d’ajouter la fiche aux contacts du téléphone : idéal pour une carte de visite ou un badge.",
    privacy: "Ces coordonnées sont enregistrées dans votre compte, visibles par vous seul. Une fois imprimées, elles sont lisibles par toute personne qui scanne le code : n’y mettez que ce que vous acceptez de diffuser.",
    empty: { firstName: "", lastName: "", org: "", jobTitle: "", mobile: "", phone: "", email: "", url: "", street: "", zip: "", city: "", country: "", note: "" },
    fields: [
      { key: "firstName", label: "Prénom", maxlength: 60, autocomplete: "given-name" },
      { key: "lastName", label: "Nom", maxlength: 60, autocomplete: "family-name" },
      { key: "org", label: "Organisation", maxlength: 80, autocomplete: "organization" },
      { key: "jobTitle", label: "Fonction", maxlength: 80, autocomplete: "organization-title" },
      { key: "mobile", label: "Mobile", type: "tel", maxlength: 30, placeholder: "+33 6 12 34 56 78" },
      { key: "phone", label: "Téléphone fixe", type: "tel", maxlength: 30 },
      { key: "email", label: "E-mail", type: "email", maxlength: 120, full: true },
      { key: "url", label: "Site web", type: "url", maxlength: 300, placeholder: "https://…", full: true },
      { key: "street", label: "Adresse", maxlength: 120, full: true },
      { key: "zip", label: "Code postal", maxlength: 12 },
      { key: "city", label: "Ville", maxlength: 60 },
      { key: "country", label: "Pays", maxlength: 60 },
      { key: "note", label: "Note", type: "textarea", maxlength: 300, full: true },
    ],
    defaults: { ecc: "M" },
    presets: { Contact: { dotStyle: "soft", eyeFrame: "rounded", eyeBall: "rounded", frame: "label-bottom", frameColor: "#17183b", frameText: "Mes coordonnées" } },
    validate(d) {
      const errors = {}, warnings = [];
      if (!str(d.firstName) && !str(d.lastName) && !str(d.org)) errors.lastName = "Indiquez au moins un nom ou une organisation.";
      if (str(d.email) && !EMAIL_RE.test(str(d.email))) errors.email = "Adresse e-mail invalide.";
      if (str(d.mobile) && !phoneOk(d.mobile)) errors.mobile = "Numéro invalide : chiffres, espaces et « + » initial.";
      if (str(d.phone) && !phoneOk(d.phone)) errors.phone = "Numéro invalide : chiffres, espaces et « + » initial.";
      if (str(d.url) && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(str(d.url))) errors.url = "Adresse web complète attendue (https://…).";
      if (!Object.keys(errors).length) sizeWarnings(vcardText(d), warnings);
      return { errors, warnings };
    },
    payload: vcardText,
    display: vcardText,
    filename: (d) => slugFile("contact", vcardName(d) || d.org),
    summary: (d) => [vcardName(d), str(d.org), str(d.mobile) || str(d.phone), str(d.email)].filter(Boolean).join(" · "),
    defaultTitle: (d) => vcardName(d) || str(d.org),
    file: { ext: "vcf", mime: "text/vcard", label: "Télécharger la fiche .vcf", build: (d) => vcardText(d) + "\r\n" },
  },

  event: {
    intro: "Un scan propose d’ajouter l’événement à l’agenda du téléphone (date, heure, lieu, description).",
    empty: { title: "", location: "", allDay: false, start: "", end: "", description: "", url: "" },
    fields: [
      { key: "title", label: "Titre de l’événement", maxlength: 120, full: true, placeholder: "Ex. Fête de quartier" },
      { key: "location", label: "Lieu", maxlength: 160, full: true, placeholder: "Place du Marché, Lyon" },
      { key: "allDay", label: "Toute la journée", type: "checkbox" },
      { key: "start", label: "Début", type: (d) => (d.allDay ? "date" : "datetime-local") },
      { key: "end", label: "Fin", type: (d) => (d.allDay ? "date" : "datetime-local"), hint: "Facultative : une heure après le début par défaut." },
      { key: "description", label: "Description", type: "textarea", maxlength: 500, full: true },
      { key: "url", label: "Lien (facultatif)", type: "url", maxlength: 300, full: true, placeholder: "https://…" },
    ],
    defaults: { ecc: "M" },
    presets: { Agenda: { dotStyle: "rounded", eyeFrame: "rounded", eyeBall: "rounded", frame: "label-bottom", frameColor: "#ff4f8b", frameText: "Ajouter à l’agenda" } },
    validate(d) {
      const errors = {}, warnings = [];
      const { start, end } = eventDates(d);
      if (!str(d.title)) errors.title = "Donnez un titre à l’événement.";
      if (!start) errors.start = "Indiquez la date de début.";
      else if (str(d.end) && end < start) errors.end = "La fin précède le début.";
      if (str(d.url) && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(str(d.url))) errors.url = "Adresse web complète attendue (https://…).";
      if (start && !Object.keys(errors).length) {
        if (end < new Date()) warnings.push("Cet événement est déjà passé.");
        sizeWarnings(veventLines(d).join("\r\n"), warnings);
      }
      return { errors, warnings };
    },
    // Format VEVENT court : reconnu par l'appareil photo d'iOS et par les lecteurs Android (ZXing)
    payload: (d) => veventLines(d).join("\r\n"),
    display: (d) => veventLines(d).join("\r\n"),
    filename: (d) => slugFile("evenement", d.title),
    summary(d) {
      const { allDay, start } = eventDates(d);
      const when = start ? (allDay ? fmtDay : fmtDayTime).format(start) : "";
      return [str(d.title), when, str(d.location)].filter(Boolean).join(" · ");
    },
    defaultTitle: (d) => str(d.title),
    file: {
      ext: "ics", mime: "text/calendar", label: "Télécharger l’événement .ics",
      build: (d, id) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//URLHub//FR", "CALSCALE:GREGORIAN",
        ...veventLines({ ...d, uid: `${id || Date.now()}@urlhub` }, { full: true }), "END:VCALENDAR", ""].join("\r\n"),
    },
  },

  email: {
    intro: "Un scan ouvre la messagerie avec le destinataire, l’objet et le message déjà remplis : il ne reste qu’à envoyer.",
    empty: { to: "", subject: "", body: "" },
    fields: [
      { key: "to", label: "Destinataire", type: "email", maxlength: 200, full: true, placeholder: "contact@exemple.fr", hint: "Plusieurs adresses : séparez-les par des virgules." },
      { key: "subject", label: "Objet", maxlength: 150, full: true },
      { key: "body", label: "Message", type: "textarea", maxlength: 600, full: true },
    ],
    defaults: { ecc: "M" },
    presets: { Courrier: { dotStyle: "rounded", eyeFrame: "rounded", eyeBall: "circle", frame: "label-bottom", frameColor: "#2b2fd1", frameText: "Écrivez-nous" } },
    validate(d) {
      const errors = {}, warnings = [];
      const list = str(d.to).split(/\s*,\s*/).filter(Boolean);
      if (!list.length) errors.to = "Indiquez l’adresse du destinataire.";
      else if (!list.every((a) => EMAIL_RE.test(a))) errors.to = "Adresse e-mail invalide.";
      if (!Object.keys(errors).length) sizeWarnings(QR_TYPES.email.payload(d), warnings);
      return { errors, warnings };
    },
    payload(d) {
      const to = str(d.to).split(/\s*,\s*/).filter(Boolean).join(",");
      const q = [];
      if (str(d.subject)) q.push("subject=" + encodeURIComponent(str(d.subject)));
      if (str(d.body)) q.push("body=" + encodeURIComponent(String(d.body).replace(/\r\n/g, "\n").trim()).replace(/%0A/g, "%0D%0A"));
      return `mailto:${to}${q.length ? "?" + q.join("&") : ""}`;
    },
    display: (d) => QR_TYPES.email.payload(d),
    filename: (d) => slugFile("email", str(d.to).split(/[@,]/)[0]),
    summary: (d) => [str(d.to), str(d.subject)].filter(Boolean).join(" · "),
    defaultTitle: (d) => (str(d.subject) || (str(d.to) ? `E-mail à ${str(d.to)}` : "")),
  },

  sms: {
    intro: "Un scan ouvre l’application de messages avec le numéro et le texte déjà saisis : vote, inscription, mot-clé…",
    empty: { phone: "", message: "" },
    fields: [
      { key: "phone", label: "Numéro", type: "tel", maxlength: 30, placeholder: "+33 6 12 34 56 78", full: true },
      { key: "message", label: "Message", type: "textarea", maxlength: 300, full: true, hint: "Facultatif. Le destinataire peut le modifier avant l’envoi." },
    ],
    defaults: { ecc: "M" },
    presets: { Message: { dotStyle: "dots", eyeFrame: "circle", eyeBall: "circle", frame: "bubble", frameColor: "#138a5e", frameText: "Envoyez un SMS" } },
    validate(d) {
      const errors = {}, warnings = [];
      if (!str(d.phone)) errors.phone = "Indiquez le numéro.";
      else if (!phoneOk(d.phone)) errors.phone = "Numéro invalide : chiffres, espaces et « + » initial.";
      if (!errors.phone && !cleanPhone(d.phone).startsWith("+")) warnings.push("Ajoutez l’indicatif international (+33…) si le code peut être scanné depuis l’étranger.");
      return { errors, warnings };
    },
    // SMSTO: est compris par l'appareil photo d'iOS et d'Android
    payload: (d) => `SMSTO:${cleanPhone(d.phone)}:${String(d.message || "").trim()}`,
    display: (d) => `SMSTO:${cleanPhone(d.phone)}:${String(d.message || "").trim()}`,
    filename: (d) => slugFile("sms", cleanPhone(d.phone)),
    summary: (d) => [str(d.phone), str(d.message) ? `« ${str(d.message).slice(0, 50)}${str(d.message).length > 50 ? "…" : ""} »` : ""].filter(Boolean).join(" · "),
    defaultTitle: (d) => (str(d.phone) ? `SMS au ${str(d.phone)}` : ""),
  },

  geo: {
    intro: "Un scan ouvre l’application de cartes sur le point choisi : entrée d’un site, lieu de rendez-vous, parking…",
    privacy: "« Ma position » interroge la localisation de cet appareil, une seule fois, uniquement si vous cliquez.",
    empty: { label: "", lat: "", lng: "", format: "maps", paste: "" },
    fields: [
      { key: "paste", label: "Coller des coordonnées ou un lien de carte", maxlength: 600, full: true, transient: true,
        placeholder: "48.8584, 2.2945 ou https://maps.google.com/…", hint: "Les coordonnées sont extraites automatiquement." },
      { key: "locate", label: "Utiliser ma position actuelle", type: "button", full: true },
      { key: "lat", label: "Latitude", inputmode: "decimal", maxlength: 20, placeholder: "48.858400" },
      { key: "lng", label: "Longitude", inputmode: "decimal", maxlength: 20, placeholder: "2.294500" },
      { key: "label", label: "Nom du lieu", maxlength: 80, full: true, placeholder: "Ex. Entrée principale" },
      { key: "format", label: "Format du code", type: "select", options: GEO_FORMATS, full: true,
        hint: "Le lien de carte s’ouvre partout (iPhone, Android, ordinateur). Le format geo: n’est pas reconnu par l’appareil photo de l’iPhone." },
    ],
    defaults: { ecc: "M" },
    presets: { Repère: { dotStyle: "rounded", eyeFrame: "circle", eyeBall: "circle", frame: "label-bottom", frameColor: "#c2352b", frameText: "Itinéraire" } },
    validate(d) {
      const errors = {}, warnings = [];
      const lat = num(d.lat), lng = num(d.lng);
      if (lat == null) errors.lat = "Indiquez la latitude.";
      else if (Math.abs(lat) > 90) errors.lat = "Latitude entre -90 et 90.";
      if (lng == null) errors.lng = "Indiquez la longitude.";
      else if (Math.abs(lng) > 180) errors.lng = "Longitude entre -180 et 180.";
      if (!Object.keys(errors).length && lat === 0 && lng === 0) warnings.push("Le point 0, 0 se trouve en plein océan : vérifiez les coordonnées.");
      return { errors, warnings };
    },
    payload: geoText,
    display: geoText,
    filename: (d) => slugFile("position", d.label || `${d.lat}-${d.lng}`),
    summary: (d) => [str(d.label), str(d.lat) && str(d.lng) ? `${str(d.lat)}, ${str(d.lng)}` : ""].filter(Boolean).join(" · "),
    defaultTitle: (d) => str(d.label) || (str(d.lat) ? `Position ${str(d.lat)}, ${str(d.lng)}` : ""),
    stored: (d) => ({ label: str(d.label), lat: str(d.lat), lng: str(d.lng), format: d.format || "maps" }),
  },
};

export const QR_TYPE_KEYS = Object.keys(QR_TYPES);

/** Données à enregistrer : champs connus uniquement, champs éphémères et clé Wi-Fi exclus. */
export function storedData(type, data) {
  const t = QR_TYPES[type];
  if (t.stored) return t.stored(data);
  const out = {};
  for (const f of t.fields) {
    if (f.transient || f.type === "button") continue;
    const v = data[f.key];
    out[f.key] = typeof v === "boolean" ? v : String(v ?? "").slice(0, f.maxlength || 600);
  }
  return out;
}

/** Texte de recherche d'un QR code (jamais la clé Wi-Fi). */
export function searchText(type, data) {
  const t = QR_TYPES[type];
  if (!t) return "";
  if (t.searchText) return t.searchText(data);
  return Object.values(storedData(type, data)).filter((v) => typeof v === "string").join(" ");
}
