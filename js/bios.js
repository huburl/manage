// Pages « link-in-bio » : bios/{id}. Le contenu d'une page publiée est public par nature.
// Adresse publique lisible : /@slug, réservée dans bioSlugs/{slug} → { ownerId, bioId }.
import {
  collection, doc, getDoc, onSnapshot, query, where, writeBatch, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase.js";
import { randomId, slugify, SLUG_PATTERN, RESERVED_SLUGS, hostOf } from "./utils.js";
import { DEFAULT_THEME } from "./bio-render.js";

export const MAX_BIO_ITEMS = 50;

const slugRef = (slug) => doc(db, "bioSlugs", slug);

export function watchBios(uid, callback, onError) {
  return onSnapshot(query(collection(db, "bios"), where("ownerId", "==", uid)), (s) => {
    callback(s.docs.map((d) => ({ id: d.id, ...d.data() })));
  }, onError);
}

export function newBio(init = {}) {
  return {
    id: randomId(20),
    title: "Ma page de liens",
    description: "",
    avatar: "🔗",
    theme: { ...DEFAULT_THEME },
    items: [],
    published: true,
    slug: "",
    savedSlug: "",
    isNew: true,
    ...init,
  };
}

/** Vérifie qu'une adresse /@slug est libre (ou déjà à cette page). */
export async function checkSlug(slug, bioId) {
  if (!slug) return { ok: true };
  if (!SLUG_PATTERN.test(slug)) return { ok: false, reason: "De 3 à 40 caractères : lettres minuscules, chiffres et tirets." };
  if (RESERVED_SLUGS.has(slug)) return { ok: false, reason: "Cette adresse est réservée." };
  const snap = await getDoc(slugRef(slug));
  if (snap.exists() && snap.data().bioId !== bioId) return { ok: false, reason: "Cette adresse est déjà prise." };
  return { ok: true };
}

/** Propose un slug libre à partir du titre. */
export async function suggestSlug(title, bioId) {
  const base = slugify(title).slice(0, 34) || "page";
  for (let i = 0; i < 6; i++) {
    const candidate = i === 0 && base.length >= 3 ? base : `${base}-${randomId(4).toLowerCase()}`;
    if ((await checkSlug(candidate, bioId)).ok) return candidate;
  }
  return "";
}

export async function saveBio(uid, bio) {
  const slug = String(bio.slug || "").trim().toLowerCase();
  const previous = bio.savedSlug || "";
  if (slug && slug !== previous) {
    const c = await checkSlug(slug, bio.id);
    if (!c.ok) throw new Error(`Adresse /@${slug} : ${c.reason}`);
  }
  const data = {
    ownerId: uid,
    title: String(bio.title || "").slice(0, 80),
    description: String(bio.description || "").slice(0, 300),
    avatar: String(bio.avatar || "").slice(0, 120000),
    theme: { ...DEFAULT_THEME, ...(bio.theme || {}) },
    items: (bio.items || []).slice(0, MAX_BIO_ITEMS).map((it) => ({
      id: it.id || randomId(8),
      type: it.type === "header" ? "header" : "link",
      label: String(it.label || "").slice(0, 80),
      url: it.type === "header" ? "" : String(it.url || "").slice(0, 2048),
    })),
    published: bio.published !== false,
    slug: slug || null,
    updatedAt: serverTimestamp(),
  };
  if (bio.isNew) data.createdAt = serverTimestamp();

  // Page + réservation de l'adresse dans la même écriture atomique
  const batch = writeBatch(db);
  batch.set(doc(db, "bios", bio.id), data, { merge: true });
  if (slug && slug !== previous) batch.set(slugRef(slug), { ownerId: uid, bioId: bio.id });
  if (previous && previous !== slug) batch.delete(slugRef(previous));
  await batch.commit();
  return slug;
}

export async function deleteBio(bio) {
  const batch = writeBatch(db);
  if (bio.slug) batch.delete(slugRef(bio.slug));
  batch.delete(doc(db, "bios", bio.id));
  await batch.commit();
}

/** Mini-page express à partir d'une liste d'adresses déjà normalisées. */
export function quickBioFromUrls(urls, title = "Mes liens") {
  return newBio({
    title,
    avatar: "🔗",
    items: urls.slice(0, MAX_BIO_ITEMS).map((url) => ({
      id: randomId(8), type: "link", url,
      label: hostOf(url).replace(/^www\./, "") || url,
    })),
  });
}

