// Statistiques : agrégation des clics et rendu (SVG + HTML, sans librairie).
import { escapeHtml, toDate, formatDateTime } from "./utils.js";

const DAY = 86400000;
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export function aggregate(clicks, days = 30) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setTime(start.getTime() - (days - 1) * DAY);
  const buckets = [];
  const index = new Map();
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * DAY);
    const b = { date: d, link: 0, qr: 0 };
    buckets.push(b);
    index.set(dayKey(d), b);
  }
  const devices = {}, sources = { link: 0, qr: 0 }, referrers = {}, codes = {};
  const os = {}, browsers = {}, langs = {}, countries = {}, cities = {};
  const consent = { granted: 0, denied: 0 };
  const points = [];
  const inc = (m, k) => { if (k) m[k] = (m[k] || 0) + 1; };
  for (const c of clicks) {
    const at = toDate(c.at);
    if (!at) continue;
    const b = index.get(dayKey(at));
    const src = c.source === "qr" ? "qr" : "link";
    if (b) b[src]++;
    sources[src]++;
    devices[c.device || "inconnu"] = (devices[c.device || "inconnu"] || 0) + 1;
    const ref = c.referrer || (src === "qr" ? "scan QR" : "accès direct");
    referrers[ref] = (referrers[ref] || 0) + 1;
    if (c.code) codes[c.code] = (codes[c.code] || 0) + 1;
    inc(os, c.os);
    inc(browsers, c.browser);
    inc(langs, c.lang ? String(c.lang).slice(0, 2).toLowerCase() : null);
    inc(countries, c.country);
    inc(cities, c.city ? (c.country ? `${c.city} (${c.country})` : c.city) : null);
    if (c.consent === "granted" || c.consent === "denied") consent[c.consent]++;
    if (typeof c.lat === "number" && typeof c.lng === "number") points.push([c.lat, c.lng]);
  }
  return {
    buckets, devices, sources, referrers, codes, total: clicks.length,
    os, browsers, langs, countries, cities, consent, points,
    hasDetails: Object.keys(os).length + Object.keys(countries).length + points.length > 0,
  };
}

const fmtDay = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });

/** Histogramme empilé : clics (bleu lien) et scans (violet « lien visité »). */
export function dailyChartSvg(buckets) {
  const W = 640, H = 200, padL = 28, padB = 24, padT = 8;
  const max = Math.max(1, ...buckets.map((b) => b.link + b.qr));
  const step = (W - padL) / buckets.length;
  const bw = Math.max(2, step * 0.7);
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  let bars = "";
  buckets.forEach((b, i) => {
    const x = padL + i * step + (step - bw) / 2;
    const yl = y(b.link), yq = y(b.link + b.qr);
    const title = `${fmtDay.format(b.date)} : ${b.link} clic(s), ${b.qr} scan(s)`;
    bars += `<g><title>${escapeHtml(title)}</title>`;
    if (b.link) bars += `<rect x="${x}" y="${yl}" width="${bw}" height="${H - padB - yl}" rx="1.5" class="bar-link"/>`;
    if (b.qr) bars += `<rect x="${x}" y="${yq}" width="${bw}" height="${yl - yq}" rx="1.5" class="bar-qr"/>`;
    if (!b.link && !b.qr) bars += `<rect x="${x}" y="${H - padB - 1}" width="${bw}" height="1" class="bar-empty"/>`;
    bars += `</g>`;
  });
  const labels = buckets.map((b, i) => ((i % 7 === 0 && buckets.length - 1 - i >= 4) || i === buckets.length - 1)
    ? `<text x="${padL + i * step + step / 2}" y="${H - 6}" text-anchor="middle">${fmtDay.format(b.date)}</text>` : "").join("");
  const grid = [0, 0.5, 1].map((f) => {
    const v = Math.round(max * f);
    return `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Clics et scans par jour sur ${buckets.length} jours">${grid}${bars}${labels}</svg>
  <p class="legend"><span class="key key-link"></span>Clics <span class="key key-qr"></span>Scans de QR code</p>`;
}

/** Barres horizontales pour une répartition { libellé: nombre }. */
export function breakdownHtml(map, { limit = 6, labels = {} } = {}) {
  const entries = Object.entries(map).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, limit);
  if (!entries.length) return `<p class="muted">Pas encore de données.</p>`;
  const total = entries.reduce((s, [, v]) => s + v, 0);
  return `<ul class="breakdown">${entries.map(([k, v]) => `
    <li><span class="bd-label">${escapeHtml(labels[k] || k)}</span>
      <span class="bd-bar"><span style="width:${Math.round((v / total) * 100)}%"></span></span>
      <span class="bd-val">${v}</span></li>`).join("")}</ul>`;
}

function detailLine(c) {
  const parts = [];
  if (c.city || c.region || c.country) parts.push([c.city, c.region, c.country].filter(Boolean).join(", "));
  if (typeof c.lat === "number") parts.push(`${c.lat.toFixed(2)}, ${c.lng.toFixed(2)}`);
  if (c.os || c.browser) parts.push([c.os, c.browser].filter(Boolean).join(" / "));
  if (c.ip) parts.push(`IP ${c.ip}`);
  return parts.join(" ; ");
}

export function recentListHtml(clicks, max = 30) {
  if (!clicks.length) return `<p class="muted">Aucun clic pour l’instant. Partagez le lien court ou imprimez le QR code.</p>`;
  return `<ol class="recent">${clicks.slice(0, max).map((c) => {
    const detail = detailLine(c);
    return `
    <li><time>${formatDateTime(c.at)}</time>
      <span class="pill ${c.source === "qr" ? "pill-qr" : "pill-link"}">${c.source === "qr" ? "Scan" : "Clic"}</span>
      <span>${escapeHtml(c.device || "")}</span>
      <span class="muted">${escapeHtml(c.referrer || "")}</span>
      ${detail ? `<span class="recent-detail">${escapeHtml(detail)}</span>` : ""}
      ${c.consent === "denied" ? `<span class="recent-detail muted">Collecte détaillée refusée</span>` : ""}</li>`;
  }).join("")}</ol>`;
}

/**
 * Nuage de points des positions précises (équirectangulaire, cadré sur les points).
 * Volontairement sans fond de carte : aucune tuile n'est chargée chez un tiers.
 */
export function pointsSvg(points) {
  if (!points.length) return "";
  const lats = points.map((p) => p[0]), lngs = points.map((p) => p[1]);
  let [a, b, c, d] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const padLat = Math.max(0.05, (b - a) * 0.15), padLng = Math.max(0.05, (d - c) * 0.15);
  a -= padLat; b += padLat; c -= padLng; d += padLng;
  const W = 640, H = 260;
  const x = (lng) => ((lng - c) / (d - c)) * W;
  const y = (lat) => H - ((lat - a) / (b - a)) * H;
  const counts = new Map();
  points.forEach(([la, ln]) => { const k = `${la},${ln}`; counts.set(k, (counts.get(k) || 0) + 1); });
  const dots = [...counts].map(([k, n]) => {
    const [la, ln] = k.split(",").map(Number);
    return `<circle cx="${x(ln).toFixed(1)}" cy="${y(la).toFixed(1)}" r="${Math.min(14, 4 + Math.sqrt(n) * 2).toFixed(1)}" class="pt"><title>${la.toFixed(2)}, ${ln.toFixed(2)} : ${n} visite(s)</title></circle>`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Positions approximatives des visiteurs">
    <text x="6" y="14">${b.toFixed(2)}° N</text><text x="6" y="${H - 6}">${a.toFixed(2)}° N</text>
    <text x="${W - 6}" y="${H - 6}" text-anchor="end">${c.toFixed(2)}° à ${d.toFixed(2)}° E</text>${dots}</svg>
  <p class="legend">Positions arrondies à environ 1 km, pour les visiteurs ayant accepté.</p>`;
}

/** Bloc « collecte détaillée » des statistiques, vide s'il n'y a rien à montrer. */
export function detailsHtml(agg, labels = {}) {
  const { consent } = agg;
  const asked = consent.granted + consent.denied;
  if (!agg.hasDetails && !asked) return "";
  const rate = asked ? Math.round((consent.granted / asked) * 100) : 0;
  const block = (title, map, limit = 6) => Object.keys(map).length
    ? `<section><h3>${title}</h3>${breakdownHtml(map, { limit, labels: labels[title] || {} })}</section>` : "";
  return `
    <h3>Collecte détaillée</h3>
    <p class="muted small">${asked ? `${consent.granted} visiteur(s) sur ${asked} ont accepté (${rate} %).` : ""}</p>
    <div class="stats-grid">
      ${block("Pays", agg.countries)}
      ${block("Villes", agg.cities, 8)}
      ${block("Systèmes", agg.os)}
      ${block("Navigateurs", agg.browsers)}
      ${block("Langues", agg.langs)}
    </div>
    ${agg.points.length ? `<h3>Positions précises</h3>${pointsSvg(agg.points)}` : ""}`;
}
