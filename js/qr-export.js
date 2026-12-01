// Exports du QR code (SVG, PNG haute résolution, PDF vectoriel) et tests de lisibilité.
import { downloadBlob, contrastRatio } from "./utils.js";
import { normalizeQr } from "./qr-render.js";

const JSPDF_URL = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
const SVG2PDF_URL = "https://cdn.jsdelivr.net/npm/svg2pdf.js@2.2.3/dist/svg2pdf.umd.min.js";

const loaded = new Map();
function loadScript(src) {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = res;
      s.onerror = () => { loaded.delete(src); rej(new Error("Chargement impossible : " + src)); };
      document.head.appendChild(s);
    }));
  }
  return loaded.get(src);
}

function withSize(svg, w, h) {
  return svg.replace(/^<svg([^>]*?) width="[^"]*" height="[^"]*"/, `<svg$1 width="${w}" height="${h}"`);
}

/** Dessine le SVG dans un canvas à la taille voulue (en pixels). */
export async function svgToCanvas(svg, width, height, whiteBackground = false) {
  const w = Math.round(width), h = Math.round(height);
  const blob = new Blob([withSize(svg, w, h)], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (whiteBackground) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function exportSvg(render, filename) {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n` + render.svg;
  downloadBlob(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }), filename + ".svg");
}

/** PNG : `size` = largeur en pixels (la hauteur suit les proportions, cadre compris). */
export async function exportPng(render, filename, size = 2048) {
  const h = (size * render.height) / render.width;
  const canvas = await svgToCanvas(render.svg, size, h, false);
  const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
  downloadBlob(blob, `${filename}-${size}px.png`);
}

/** PDF vectoriel à la taille d'impression demandée (largeur en mm). Repli en image 600 dpi. */
export async function exportPdf(render, filename, widthMm = 50) {
  await loadScript(JSPDF_URL);
  const { jsPDF } = window.jspdf;
  const w = Number(widthMm) || 50;
  const h = (w * render.height) / render.width;
  const pdf = new jsPDF({ unit: "mm", format: [w, h], orientation: w > h ? "landscape" : "portrait", compress: true });
  let vector = false;
  try {
    await loadScript(SVG2PDF_URL);
    const holder = document.createElement("div");
    holder.style.cssText = "position:fixed;left:-10000px;top:0;width:10px;height:10px;overflow:hidden";
    holder.innerHTML = render.svg;
    document.body.appendChild(holder);
    const el = holder.querySelector("svg");
    try {
      if (typeof pdf.svg === "function") await pdf.svg(el, { x: 0, y: 0, width: w, height: h });
      else await window.svg2pdf.svg2pdf(el, pdf, { x: 0, y: 0, width: w, height: h });
      vector = true;
    } finally {
      holder.remove();
    }
  } catch (err) {
    console.warn("PDF vectoriel indisponible, export en image :", err);
  }
  if (!vector) {
    const px = Math.round((w / 25.4) * 600);
    const canvas = await svgToCanvas(render.svg, px, (px * render.height) / render.width, false);
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, w, h);
  }
  pdf.save(`${filename}-${w}mm.pdf`);
  return vector;
}

/** Vérifications de base : contraste, inversion, taille du logo, marge. */
export function readabilityChecks(rawCfg) {
  const c = normalizeQr(rawCfg);
  const out = [];
  const bg = c.transparent ? "#ffffff" : c.bg;
  const colors = [c.fg];
  if (c.gradient) colors.push(c.fg2);
  if (c.eyeColor) colors.push(c.eyeColor);
  const worst = Math.min(...colors.map((col) => contrastRatio(col, bg)));
  if (worst >= 4.5) out.push({ level: "ok", text: `Contraste suffisant (${worst.toFixed(1)}:1).` });
  else if (worst >= 3) out.push({ level: "warn", text: `Contraste juste (${worst.toFixed(1)}:1) : foncez les modules ou éclaircissez le fond.` });
  else out.push({ level: "bad", text: `Contraste trop faible (${worst.toFixed(1)}:1) : beaucoup de téléphones ne liront pas ce code.` });

  if (contrastRatio(c.fg, "#000000") > contrastRatio(bg, "#000000")) {
    out.push({ level: "warn", text: "Modules plus clairs que le fond : certains lecteurs ne gèrent pas les codes inversés." });
  }
  if (c.logo) {
    if (c.logoSize > 0.26) out.push({ level: "warn", text: "Logo grand : réduisez-le sous 25 % si la lecture échoue." });
    else out.push({ level: "ok", text: "Logo de taille raisonnable (correction d’erreur maximale activée)." });
  }
  if (Number(c.margin) < 2 && c.frame === "none") {
    out.push({ level: "warn", text: "Marge inférieure à 2 modules : laissez de l’espace vide autour du code imprimé." });
  }
  if (c.transparent) out.push({ level: "info", text: "Fond transparent : à poser sur un support clair et uni." });
  return out;
}

/** Décodage réel du QR avec l'API BarcodeDetector du navigateur, si elle existe. */
export async function decodeTest(render, expected) {
  if (!("BarcodeDetector" in window)) return { supported: false };
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (!formats.includes("qr_code")) return { supported: false };
    const w = 640, h = (w * render.height) / render.width;
    const canvas = await svgToCanvas(render.svg, w, h, true);
    const found = await new window.BarcodeDetector({ formats: ["qr_code"] }).detect(canvas);
    const value = found[0]?.rawValue || "";
    return { supported: true, ok: found.some((f) => f.rawValue === expected), value };
  } catch (err) {
    return { supported: false, error: err.message };
  }
}
