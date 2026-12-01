// Décorateur de QR code : contrôles, aperçu en direct, tests et exports.
import { DEFAULT_QR, normalizeQr, renderQrSvg } from "./qr-render.js";
import { exportSvg, exportPng, exportPdf, readabilityChecks, decodeTest } from "./qr-export.js";
import { escapeHtml, imageFileToDataUrl, toast, debounce } from "./utils.js";

const PRESETS = {
  Classique: {},
  Cobalt: { dotStyle: "rounded", eyeFrame: "rounded", eyeBall: "rounded", fg: "#1f4fe0", eyeColor: "#13308c" },
  Visité: { dotStyle: "soft", eyeFrame: "rounded", eyeBall: "circle", gradient: true, fg: "#6b3fa0", fg2: "#1f4fe0", gradientAngle: 35 },
  Points: { dotStyle: "dots", eyeFrame: "circle", eyeBall: "circle" },
  Étiquette: { dotStyle: "square", frame: "label-bottom", frameColor: "#1b2430", frameText: "Scannez-moi" },
  Bulle: { dotStyle: "rounded", eyeFrame: "rounded", eyeBall: "rounded", frame: "bubble", frameColor: "#1f4fe0" },
};

const choice = (name, value, options) => `
  <div class="seg" role="radiogroup" data-field="${name}">
    ${options.map(([v, label]) => `<button type="button" role="radio" data-value="${v}" aria-checked="${v === value}">${label}</button>`).join("")}
  </div>`;

/**
 * Options :
 * - getText(track)  : texte à encoder (null ou "" = rien à afficher, voir emptyText) ;
 * - filename()      : nom de fichier des exports, sans extension ;
 * - tracking        : affiche l'option « Compter les scans » (liens courts uniquement) ;
 * - displayText(t)  : texte affiché sous l'aperçu (ex. contenu avec la clé masquée) ;
 * - emptyText       : message quand getText ne renvoie rien ;
 * - successText     : message d'une lecture réussie ;
 * - presets         : modèles supplémentaires, ajoutés à ceux par défaut ;
 * - defaults        : réglages de départ.
 */
export function createQrDesigner(root, {
  getText,
  filename = () => "qrcode",
  tracking = true,
  displayText = (t) => t,
  emptyText = "Complétez le formulaire pour afficher le QR code.",
  successText = "Lecture réussie : le code renvoie bien vers le lien court.",
  presets: extraPresets = {},
  defaults = {},
} = {}) {
  const presets = { ...PRESETS, ...extraPresets };
  let cfg = normalizeQr({ ...DEFAULT_QR, trackScans: true, ...defaults });
  let lastRender = null;

  root.innerHTML = `
  <div class="qrd">
    <div class="qrd-preview">
      <div class="qrd-canvas checker" data-ref="canvas"></div>
      <p class="qrd-encoded" data-ref="encoded"></p>
      <div class="qrd-export">
        <button type="button" class="btn" data-act="svg">SVG</button>
        <div class="split">
          <button type="button" class="btn" data-act="png">PNG</button>
          <select data-ref="pngSize" aria-label="Taille du PNG">
            <option value="1024">1024 px</option><option value="2048" selected>2048 px</option><option value="4096">4096 px</option>
          </select>
        </div>
        <div class="split">
          <button type="button" class="btn" data-act="pdf">PDF</button>
          <select data-ref="pdfSize" aria-label="Largeur imprimée du PDF">
            <option value="30">3 cm</option><option value="50" selected>5 cm</option><option value="80">8 cm</option>
            <option value="100">10 cm</option><option value="150">15 cm</option><option value="200">20 cm</option>
          </select>
        </div>
      </div>
      <button type="button" class="btn btn-ghost wide" data-act="test">Tester la lecture</button>
      <ul class="qrd-checks" data-ref="checks"></ul>
    </div>

    <div class="qrd-controls">
      <fieldset>
        <legend>Modèles</legend>
        <div class="chips" data-ref="presets">
          ${Object.keys(presets).map((p) => `<button type="button" class="chip" data-preset="${p}">${p}</button>`).join("")}
        </div>
      </fieldset>

      <fieldset ${tracking ? "" : "hidden"}>
        <legend>Contenu</legend>
        <label class="check"><input type="checkbox" data-field="trackScans"> Compter les scans à part des clics</label>
        <p class="hint">Le QR pointe toujours vers le lien court : changer la destination ne demande pas de le réimprimer.</p>
      </fieldset>

      <fieldset>
        <legend>Forme des modules</legend>
        <div data-slot="dotStyle"></div>
        <div class="row2">
          <div><span class="lbl">Contour des repères</span><div data-slot="eyeFrame"></div></div>
          <div><span class="lbl">Centre des repères</span><div data-slot="eyeBall"></div></div>
        </div>
      </fieldset>

      <fieldset>
        <legend>Couleurs</legend>
        <div class="row2">
          <label class="color"><input type="color" data-field="fg"> Modules</label>
          <label class="color"><input type="color" data-field="bg"> Fond</label>
        </div>
        <label class="check"><input type="checkbox" data-field="transparent"> Fond transparent</label>
        <label class="check"><input type="checkbox" data-field="gradient"> Dégradé</label>
        <div class="sub" data-show="gradient">
          <div class="row2">
            <label class="color"><input type="color" data-field="fg2"> Seconde couleur</label>
            <label class="field">Type
              <select data-field="gradientType"><option value="linear">Linéaire</option><option value="radial">Radial</option></select>
            </label>
          </div>
          <label class="field" data-show="gradientLinear">Angle <input type="range" min="0" max="360" step="5" data-field="gradientAngle"></label>
        </div>
        <label class="check"><input type="checkbox" data-ref="eyeToggle"> Couleur distincte pour les repères</label>
        <div class="sub" data-show="eyeColor">
          <label class="color"><input type="color" data-field="eyeColor"> Repères</label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Logo</legend>
        <div class="logo-row">
          <label class="btn btn-ghost file">Choisir une image<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" data-ref="logoFile" hidden></label>
          <button type="button" class="btn btn-ghost" data-act="logo-remove">Retirer</button>
        </div>
        <div class="sub" data-show="logo">
          <label class="field">Taille <input type="range" min="0.1" max="0.3" step="0.01" data-field="logoSize"></label>
          <label class="check"><input type="checkbox" data-field="logoPlate"> Pastille de fond derrière le logo</label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Cadre</legend>
        <div data-slot="frame"></div>
        <div class="sub" data-show="frame">
          <label class="field" data-show="frameText">Texte <input type="text" maxlength="28" data-field="frameText"></label>
          <div class="row2">
            <label class="color"><input type="color" data-field="frameColor"> Cadre</label>
            <label class="color" data-show="frameText"><input type="color" data-field="frameTextColor"> Texte</label>
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend>Réglages avancés</legend>
        <div class="row2">
          <label class="field">Correction d’erreur
            <select data-field="ecc">
              <option value="L">Faible (7 %)</option><option value="M">Moyenne (15 %)</option>
              <option value="Q">Forte (25 %)</option><option value="H">Maximale (30 %)</option>
            </select>
          </label>
          <label class="field">Marge <input type="range" min="0" max="8" step="1" data-field="margin"></label>
        </div>
      </fieldset>
    </div>
  </div>`;

  const $ = (sel) => root.querySelector(sel);
  const ref = (n) => root.querySelector(`[data-ref="${n}"]`);

  const slots = {
    dotStyle: [["square", "Carrés"], ["rounded", "Fluides"], ["soft", "Arrondis"], ["dots", "Points"], ["diamond", "Losanges"]],
    eyeFrame: [["square", "Carré"], ["rounded", "Arrondi"], ["circle", "Rond"]],
    eyeBall: [["square", "Carré"], ["rounded", "Arrondi"], ["circle", "Rond"]],
    frame: [["none", "Aucun"], ["border", "Bordure"], ["label-bottom", "Bandeau bas"], ["label-top", "Bandeau haut"], ["bubble", "Bulle"]],
  };

  function syncControls() {
    for (const [name, opts] of Object.entries(slots)) {
      root.querySelector(`[data-slot="${name}"]`).innerHTML = choice(name, cfg[name], opts);
    }
    root.querySelectorAll("[data-field]").forEach((el) => {
      const f = el.dataset.field;
      if (el.classList.contains("seg")) return;
      if (el.type === "checkbox") el.checked = !!cfg[f];
      else if (f === "eyeColor") el.value = cfg.eyeColor || cfg.fg;
      else el.value = cfg[f] ?? "";
    });
    ref("eyeToggle").checked = !!cfg.eyeColor;
    updateVisibility();
  }

  function updateVisibility() {
    const show = {
      gradient: cfg.gradient,
      gradientLinear: cfg.gradient && cfg.gradientType === "linear",
      eyeColor: !!cfg.eyeColor,
      logo: !!cfg.logo,
      frame: cfg.frame !== "none",
      frameText: cfg.frame.startsWith("label") || cfg.frame === "bubble",
    };
    root.querySelectorAll("[data-show]").forEach((el) => { el.hidden = !show[el.dataset.show]; });
  }

  function encodedText() {
    return getText(cfg.trackScans !== false);
  }

  function render() {
    const text = encodedText();
    if (!text) {
      lastRender = null;
      ref("canvas").innerHTML = `<p class="qrd-empty">${escapeHtml(emptyText)}</p>`;
      ref("encoded").textContent = "";
      ref("checks").innerHTML = "";
      return;
    }
    try {
      lastRender = renderQrSvg(text, cfg);
      ref("canvas").innerHTML = lastRender.svg;
      ref("encoded").textContent = displayText(text);
    } catch (err) {
      lastRender = null;
      ref("canvas").innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
    }
    ref("checks").innerHTML = readabilityChecks(cfg)
      .map((c) => `<li data-level="${c.level}">${escapeHtml(c.text)}</li>`).join("");
  }
  const renderSoon = debounce(render, 60);

  function set(field, value) {
    cfg = { ...cfg, [field]: value };
    updateVisibility();
    renderSoon();
  }

  root.addEventListener("click", async (e) => {
    const segBtn = e.target.closest(".seg button");
    if (segBtn) {
      const seg = segBtn.closest(".seg");
      seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b === segBtn)));
      set(seg.dataset.field, segBtn.dataset.value);
      return;
    }
    const preset = e.target.closest("[data-preset]");
    if (preset) {
      const keep = { logo: cfg.logo, logoSize: cfg.logoSize, logoPlate: cfg.logoPlate, trackScans: cfg.trackScans };
      cfg = normalizeQr({ ...DEFAULT_QR, ...defaults, ...presets[preset.dataset.preset], ...keep });
      syncControls();
      render();
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "logo-remove") { set("logo", ""); return; }
    if (!lastRender) { toast(emptyText, "error"); return; }
    const name = filename();
    try {
      if (act === "svg") exportSvg(lastRender, name);
      if (act === "png") await exportPng(lastRender, name, Number(ref("pngSize").value));
      if (act === "pdf") {
        const btn = e.target.closest("button");
        btn.disabled = true;
        const vector = await exportPdf(lastRender, name, Number(ref("pdfSize").value)).finally(() => { btn.disabled = false; });
        if (!vector) toast("PDF exporté en image haute définition (conversion vectorielle indisponible).");
      }
      if (act === "test") {
        const res = await decodeTest(lastRender, encodedText());
        const checks = ref("checks");
        const li = document.createElement("li");
        if (!res.supported) {
          li.dataset.level = "info";
          li.textContent = "Ce navigateur ne sait pas décoder les QR codes : scannez l’aperçu avec votre téléphone.";
        } else if (res.ok) {
          li.dataset.level = "ok";
          li.textContent = successText;
        } else {
          li.dataset.level = "bad";
          li.textContent = res.value ? `Le code renvoie un autre contenu : ${displayText(res.value)}` : "Lecture impossible : augmentez le contraste, réduisez le logo ou simplifiez la forme.";
        }
        checks.prepend(li);
      }
    } catch (err) {
      toast(err.message || "Export impossible.", "error");
    }
  });

  root.addEventListener("input", (e) => {
    const el = e.target;
    if (el === ref("eyeToggle")) {
      set("eyeColor", el.checked ? (cfg.eyeColor || cfg.fg) : "");
      return;
    }
    const f = el.dataset.field;
    if (!f) return;
    let v = el.type === "checkbox" ? el.checked : el.value;
    if (["margin", "gradientAngle", "logoSize"].includes(f)) v = Number(v);
    set(f, v);
  });

  ref("logoFile").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      set("logo", await imageFileToDataUrl(file, 320));
    } catch (err) {
      toast(err.message, "error");
    }
  });

  syncControls();

  return {
    setConfig(next) {
      cfg = normalizeQr({ trackScans: true, ...(next || {}) });
      syncControls();
      render();
    },
    getConfig() {
      return { ...cfg };
    },
    /** Dernier rendu (svg, largeur, hauteur), ou null. */
    getRender() {
      return lastRender;
    },
    refresh: render,
  };
}
