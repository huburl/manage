// Rendu d'un QR code en SVG à partir de la matrice fournie par la librairie
// qrcode-generator (variable globale `qrcode`, chargée depuis cdnjs).
// Tout est vectoriel : le même SVG sert à l'aperçu, à l'export SVG, PNG et PDF.

export const DEFAULT_QR = Object.freeze({
  ecc: 'M',                 // L, M, Q, H (passe automatiquement à H avec un logo)
  margin: 3,                // zone de silence, en modules
  dotStyle: 'square',       // square | rounded | soft | dots | diamond
  eyeFrame: 'square',       // square | rounded | circle
  eyeBall: 'square',        // square | rounded | circle
  fg: '#1b2430',
  eyeColor: '',             // vide = même couleur que les modules
  gradient: false,
  gradientType: 'linear',   // linear | radial
  fg2: '#1f4fe0',
  gradientAngle: 45,
  bg: '#ffffff',
  transparent: false,
  logo: '',                 // data URL (PNG/WebP/SVG), vide = pas de logo
  logoSize: 0.22,           // part de la largeur du QR (0.1 à 0.3)
  logoPlate: true,          // pastille de fond derrière le logo
  frame: 'none',            // none | border | label-bottom | label-top | bubble
  frameColor: '#1b2430',
  frameText: 'Scannez-moi',
  frameTextColor: '#ffffff',
});

const U = 10; // taille d'un module en unités SVG

export function normalizeQr(cfg) {
  return { ...DEFAULT_QR, ...(cfg || {}) };
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  }[c]));
}

/** Construit la matrice booléenne du QR. */
export function qrMatrix(text, ecc = 'M') {
  const lib = globalThis.qrcode;
  if (!lib) throw new Error('La librairie QR n’est pas chargée.');
  if (lib.stringToBytesFuncs && lib.stringToBytesFuncs['UTF-8']) {
    lib.stringToBytes = lib.stringToBytesFuncs['UTF-8'];
  }
  const qr = lib(0, ecc);
  qr.addData(String(text || ' '));
  qr.make();
  const n = qr.getModuleCount();
  const m = [];
  for (let r = 0; r < n; r++) {
    const row = [];
    for (let c = 0; c < n; c++) row.push(qr.isDark(r, c));
    m.push(row);
  }
  return m;
}

function inFinder(r, c, n) {
  return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
}

// Rectangle aux coins arrondis individuellement : rad = [hg, hd, bd, bg]
function roundRectPath(x, y, w, h, rad) {
  const [a, b, c, d] = rad.map((r) => Math.max(0, Math.min(r, w / 2, h / 2)));
  return `M${x + a},${y}H${x + w - b}` +
    (b ? `A${b},${b} 0 0 1 ${x + w},${y + b}` : '') +
    `V${y + h - c}` +
    (c ? `A${c},${c} 0 0 1 ${x + w - c},${y + h}` : '') +
    `H${x + d}` +
    (d ? `A${d},${d} 0 0 1 ${x},${y + h - d}` : '') +
    `V${y + a}` +
    (a ? `A${a},${a} 0 0 1 ${x + a},${y}` : '') + 'Z';
}

function circlePath(cx, cy, r) {
  return `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
}

function shapePath(style, x, y, size) {
  if (style === 'circle') return circlePath(x + size / 2, y + size / 2, size / 2);
  const r = style === 'rounded' ? size * 0.28 : 0;
  return roundRectPath(x, y, size, size, [r, r, r, r]);
}

function eyePaths(cfg, x, y) {
  // Anneau extérieur 7×7 (remplissage evenodd) + centre 3×3
  const outer = 7 * U, inner = 5 * U;
  let ring;
  if (cfg.eyeFrame === 'circle') {
    ring = circlePath(x + outer / 2, y + outer / 2, outer / 2) +
      circlePath(x + outer / 2, y + outer / 2, inner / 2);
  } else {
    const ro = cfg.eyeFrame === 'rounded' ? 2.2 * U : 0;
    const ri = cfg.eyeFrame === 'rounded' ? 1.3 * U : 0;
    ring = roundRectPath(x, y, outer, outer, [ro, ro, ro, ro]) +
      roundRectPath(x + U, y + U, inner, inner, [ri, ri, ri, ri]);
  }
  const ball = shapePath(cfg.eyeBall, x + 2 * U, y + 2 * U, 3 * U);
  return { ring, ball };
}

/**
 * Renvoie { svg, width, height } pour un texte et une configuration.
 * width / height sont en unités SVG (le SVG est redimensionnable à volonté).
 */
export function renderQrSvg(text, rawCfg) {
  const cfg = normalizeQr(rawCfg);
  const ecc = cfg.logo ? 'H' : cfg.ecc;
  const m = qrMatrix(text, ecc);
  const n = m.length;
  const margin = Math.max(0, Math.min(10, Number(cfg.margin) || 0));
  const S = (n + 2 * margin) * U; // côté du carré QR (avec zone de silence)
  const off = margin * U;

  // Zone réservée au logo (en modules)
  let hole = null;
  if (cfg.logo) {
    const size = Math.max(0.1, Math.min(0.3, Number(cfg.logoSize) || 0.22));
    const half = (n * size) / 2 + 0.6;
    hole = { a: n / 2 - half, b: n / 2 + half };
  }
  const isHole = (r, c) => hole && r + 0.5 > hole.a && r + 0.5 < hole.b && c + 0.5 > hole.a && c + 0.5 < hole.b;
  const dark = (r, c) => r >= 0 && c >= 0 && r < n && c < n && m[r][c] && !inFinder(r, c, n) && !isHole(r, c);

  // Modules de données
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!dark(r, c)) continue;
      const x = off + c * U, y = off + r * U;
      switch (cfg.dotStyle) {
        case 'dots':
          d += circlePath(x + U / 2, y + U / 2, U * 0.45);
          break;
        case 'diamond':
          d += `M${x + U / 2},${y}L${x + U},${y + U / 2}L${x + U / 2},${y + U}L${x},${y + U / 2}Z`;
          break;
        case 'soft':
          d += roundRectPath(x + 0.4, y + 0.4, U - 0.8, U - 0.8, [3, 3, 3, 3]);
          break;
        case 'rounded': {
          // Arrondi « fluide » : un coin s'arrondit quand aucun voisin ne le touche
          const t = dark(r - 1, c), b = dark(r + 1, c), l = dark(r, c - 1), rt = dark(r, c + 1);
          const R = U / 2;
          d += roundRectPath(x, y, U, U, [
            !t && !l ? R : 0, !t && !rt ? R : 0, !b && !rt ? R : 0, !b && !l ? R : 0,
          ]);
          break;
        }
        default:
          // Légère surépaisseur pour éviter les filets blancs à l'impression
          d += `M${x},${y}h${U + 0.05}v${U + 0.05}h${-(U + 0.05)}Z`;
      }
    }
  }

  // Yeux (motifs de positionnement)
  const eyes = [[0, 0], [0, n - 7], [n - 7, 0]].map(([r, c]) => eyePaths(cfg, off + c * U, off + r * U));
  const eyeRing = eyes.map((e) => e.ring).join('');
  const eyeBall = eyes.map((e) => e.ball).join('');

  // Remplissage (couleur unie ou dégradé)
  let defs = '';
  let fill = esc(cfg.fg);
  if (cfg.gradient) {
    if (cfg.gradientType === 'radial') {
      defs += `<radialGradient id="uhg" gradientUnits="userSpaceOnUse" cx="${S / 2}" cy="${S / 2}" r="${S * 0.62}">` +
        `<stop offset="0" stop-color="${esc(cfg.fg)}"/><stop offset="1" stop-color="${esc(cfg.fg2)}"/></radialGradient>`;
    } else {
      const a = ((Number(cfg.gradientAngle) || 0) * Math.PI) / 180;
      const cx = S / 2, cy = S / 2, L = S / 2;
      const dx = Math.cos(a) * L, dy = Math.sin(a) * L;
      defs += `<linearGradient id="uhg" gradientUnits="userSpaceOnUse" x1="${cx - dx}" y1="${cy - dy}" x2="${cx + dx}" y2="${cy + dy}">` +
        `<stop offset="0" stop-color="${esc(cfg.fg)}"/><stop offset="1" stop-color="${esc(cfg.fg2)}"/></linearGradient>`;
    }
    fill = 'url(#uhg)';
  }
  const eyeFill = cfg.eyeColor ? esc(cfg.eyeColor) : fill;

  let qr = '';
  if (!cfg.transparent) qr += `<rect x="0" y="0" width="${S}" height="${S}" fill="${esc(cfg.bg)}"/>`;
  qr += `<path d="${d}" fill="${fill}"/>`;
  qr += `<path d="${eyeRing}" fill="${eyeFill}" fill-rule="evenodd"/>`;
  qr += `<path d="${eyeBall}" fill="${eyeFill}"/>`;

  if (cfg.logo && hole) {
    const box = (hole.b - hole.a) * U;
    const bx = off + hole.a * U, by = off + hole.a * U;
    if (cfg.logoPlate) {
      const plate = cfg.transparent ? '#ffffff' : cfg.bg;
      qr += `<rect x="${bx}" y="${by}" width="${box}" height="${box}" rx="${U * 1.2}" fill="${esc(plate)}"/>`;
    }
    const pad = U * 0.8;
    qr += `<image x="${bx + pad}" y="${by + pad}" width="${box - 2 * pad}" height="${box - 2 * pad}" ` +
      `preserveAspectRatio="xMidYMid meet" href="${esc(cfg.logo)}" xlink:href="${esc(cfg.logo)}"/>`;
  }

  // Cadre
  const frame = cfg.frame || 'none';
  let W = S, H = S, body = '';
  const text_ = esc(cfg.frameText || '');
  const font = `font-family="Arial, Helvetica, sans-serif" font-weight="700"`;
  if (frame === 'none') {
    body = qr;
  } else if (frame === 'border') {
    const p = 2.5 * U, sw = 1.2 * U;
    W = H = S + 2 * p;
    body = `<rect x="${sw / 2}" y="${sw / 2}" width="${W - sw}" height="${H - sw}" rx="${2.5 * U}" fill="${cfg.transparent ? 'none' : esc(cfg.bg)}" stroke="${esc(cfg.frameColor)}" stroke-width="${sw}"/>` +
      `<g transform="translate(${p},${p})">${qr}</g>`;
  } else if (frame === 'label-bottom' || frame === 'label-top') {
    const t = 1.8 * U, band = Math.round(S * 0.2);
    W = S + 2 * t; H = S + 2 * t + band;
    const top = frame === 'label-top';
    const qy = top ? t + band : t;
    const ty = top ? (t + band) / 2 + t / 2 : S + 2 * t + band / 2 - t / 2;
    body = `<rect x="0" y="0" width="${W}" height="${H}" rx="${3 * U}" fill="${esc(cfg.frameColor)}"/>` +
      `<rect x="${t}" y="${qy}" width="${S}" height="${S}" rx="${1.2 * U}" fill="${cfg.transparent ? '#ffffff' : esc(cfg.bg)}"/>` +
      `<g transform="translate(${t},${qy})">${qr}</g>` +
      `<text x="${W / 2}" y="${ty}" ${font} font-size="${band * 0.42}" fill="${esc(cfg.frameTextColor)}" text-anchor="middle" dy="0.35em">${text_}</text>`;
  } else if (frame === 'bubble') {
    const p = 2 * U, sw = 1 * U, gap = 2 * U, pillH = Math.round(S * 0.17);
    W = S + 2 * p; H = S + 2 * p + gap + pillH;
    const pillW = Math.min(W, Math.max(S * 0.6, (cfg.frameText || '').length * pillH * 0.38 + 2 * pillH));
    const px = (W - pillW) / 2, py = S + 2 * p + gap;
    body = `<rect x="${sw / 2}" y="${sw / 2}" width="${W - sw}" height="${S + 2 * p - sw}" rx="${2.5 * U}" fill="${cfg.transparent ? 'none' : esc(cfg.bg)}" stroke="${esc(cfg.frameColor)}" stroke-width="${sw}"/>` +
      `<g transform="translate(${p},${p})">${qr}</g>` +
      `<path d="M${W / 2 - U},${py + 0.5}L${W / 2},${py - gap + U * 0.6}L${W / 2 + U},${py + 0.5}Z" fill="${esc(cfg.frameColor)}"/>` +
      `<rect x="${px}" y="${py}" width="${pillW}" height="${pillH}" rx="${pillH / 2}" fill="${esc(cfg.frameColor)}"/>` +
      `<text x="${W / 2}" y="${py + pillH / 2}" ${font} font-size="${pillH * 0.48}" fill="${esc(cfg.frameTextColor)}" text-anchor="middle" dy="0.35em">${text_}</text>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" shape-rendering="geometricPrecision">` +
    (defs ? `<defs>${defs}</defs>` : '') + body + `</svg>`;
  return { svg, width: W, height: H, modules: n };
}
