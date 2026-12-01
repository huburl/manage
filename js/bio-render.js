// Rendu d'une page « link-in-bio », partagé entre l'aperçu de l'éditeur et la page publique.
import { escapeHtml, isSafeUrl } from "./utils.js";

export const DEFAULT_THEME = Object.freeze({
  bg: "#eef1f4",
  bg2: "",
  text: "#1b2430",
  btnBg: "#ffffff",
  btnText: "#1b2430",
  btnStyle: "soft",   // soft | pill | square | outline
  font: "sans",       // sans | serif | mono | rounded
});

export const THEME_PRESETS = {
  Papier: { bg: "#eef1f4", bg2: "", text: "#1b2430", btnBg: "#ffffff", btnText: "#1b2430", btnStyle: "soft", font: "sans" },
  Encre: { bg: "#151b24", bg2: "", text: "#e9edf2", btnBg: "#232c38", btnText: "#e9edf2", btnStyle: "soft", font: "sans" },
  Cobalt: { bg: "#1f4fe0", bg2: "#13308c", text: "#ffffff", btnBg: "#ffffff", btnText: "#1f4fe0", btnStyle: "pill", font: "sans" },
  Visité: { bg: "#f3eefa", bg2: "", text: "#3b2160", btnBg: "#6b3fa0", btnText: "#ffffff", btnStyle: "pill", font: "rounded" },
  Sauge: { bg: "#e7efe9", bg2: "", text: "#1f3a2c", btnBg: "#1f3a2c", btnText: "#e7efe9", btnStyle: "square", font: "serif" },
  Terminal: { bg: "#0d1117", bg2: "", text: "#9be9a8", btnBg: "#0d1117", btnText: "#9be9a8", btnStyle: "outline", font: "mono" },
};

const FONTS = {
  sans: '"Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
  serif: '"Fraunces", Georgia, "Times New Roman", serif',
  mono: '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace',
  rounded: '"Nunito", ui-rounded, system-ui, sans-serif',
};

const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;
const color = (v, fallback) => (HEX.test(String(v || "")) ? v : fallback);

export function bioStyle(theme) {
  const t = { ...DEFAULT_THEME, ...(theme || {}) };
  const bg = color(t.bg, DEFAULT_THEME.bg);
  const bg2 = color(t.bg2, "");
  return [
    `--bio-bg:${bg}`,
    `--bio-bg-image:${bg2 ? `linear-gradient(160deg, ${bg}, ${bg2})` : "none"}`,
    `--bio-text:${color(t.text, DEFAULT_THEME.text)}`,
    `--bio-btn:${color(t.btnBg, DEFAULT_THEME.btnBg)}`,
    `--bio-btn-text:${color(t.btnText, DEFAULT_THEME.btnText)}`,
    `--bio-font:${FONTS[t.font] || FONTS.sans}`,
  ].join(";");
}

function avatarHtml(avatar) {
  const a = String(avatar || "").trim();
  if (!a) return "";
  if (/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/i.test(a)) {
    return `<div class="bio-avatar"><img src="${escapeHtml(a)}" alt=""></div>`;
  }
  return `<div class="bio-avatar bio-avatar-text" aria-hidden="true">${escapeHtml(Array.from(a).slice(0, 3).join(""))}</div>`;
}

/**
 * Renvoie le HTML (échappé) de la page.
 * Modes :
 *  - page complète (défaut) : bouton « Partager » et mention en pied de page ;
 *  - preview : aperçu de l'éditeur (liens en nouvel onglet, pas de bouton) ;
 *  - embed : version intégrée dans un autre site via <iframe> (liens en nouvel onglet ou
 *    dans la fenêtre parente selon `target`, fond transparent possible, lien vers la page complète).
 */
export function renderBioHtml(bio, { preview = false, embed = false, target = "blank", transparent = false, pageUrl = "" } = {}) {
  const t = { ...DEFAULT_THEME, ...(bio.theme || {}) };
  const linkTarget = preview || (embed && target !== "top") ? `target="_blank"` : embed ? `target="_top"` : "";
  const items = (bio.items || []).map((it) => {
    if (it.type === "header") {
      return it.label ? `<h2 class="bio-section">${escapeHtml(it.label)}</h2>` : "";
    }
    if (!it.url || !isSafeUrl(it.url)) return "";
    const label = escapeHtml(it.label || it.url);
    return `<a class="bio-link" href="${escapeHtml(it.url)}" ${linkTarget} rel="noopener noreferrer">${label}</a>`;
  }).join("");

  let foot = `<footer class="bio-foot">Page créée avec URLHub</footer>`;
  if (embed) {
    foot = pageUrl
      ? `<footer class="bio-foot"><a href="${escapeHtml(pageUrl)}" target="_blank" rel="noopener">Ouvrir la page complète</a></footer>`
      : "";
  } else if (!preview) {
    foot = `<footer class="bio-foot">
      <button type="button" class="bio-share" data-bio-share>Partager cette page</button>
      <span>Page créée avec URLHub</span>
    </footer>`;
  }

  const classes = ["bio", `bio-btn-${escapeHtml(t.btnStyle)}`, embed ? "bio-embed" : "", transparent ? "bio-clear" : ""].filter(Boolean).join(" ");
  return `<div class="${classes}" style="${bioStyle(t)}">
  <div class="bio-inner">
    ${avatarHtml(bio.avatar)}
    <h1 class="bio-title">${escapeHtml(bio.title || "")}</h1>
    ${bio.description ? `<p class="bio-desc">${escapeHtml(bio.description)}</p>` : ""}
    <nav class="bio-links">${items || (preview ? `<p class="bio-empty">Ajoutez un premier lien pour remplir la page.</p>` : "")}</nav>
    ${foot}
  </div>
</div>`;
}
