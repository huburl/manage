// Accès Firestore pour les liens courts.
//
// links/{code}                    document PUBLIC lu par la page de redirection
//                                 (destination, options d'accès, compteurs) — rien de personnel
// linkMeta/{code}                 données PRIVÉES du propriétaire (nom, notes, dossier,
//                                 tags, destination réelle, réglages du QR code)
// links/{code}/secrets/{hash}     destination d'un lien protégé ; l'identifiant est le
//                                 SHA-256 du code + mot de passe : introuvable sans le mot de passe
// links/{code}/clicks/{id}        une ligne par clic ou scan (date, appareil, source, site d'origine)
//                                 + champs détaillés si activés sur le lien ET acceptés par le visiteur
import {
  collection, collectionGroup, doc, getDoc, getDocs, onSnapshot, query, where, orderBy,
  limit, writeBatch, serverTimestamp, Timestamp, arrayUnion, arrayRemove,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase.js";
import { randomCode, secretIdFor, RESERVED_CODES, CODE_PATTERN } from "./utils.js";
import { normalizeCollect } from "./collect.js";

const linkRef = (code) => doc(db, "links", code);
const metaRef = (code) => doc(db, "linkMeta", code);
const secretRef = (code, id) => doc(db, "links", code, "secrets", id);

/** Écoute en temps réel les liens d'un utilisateur (public + privé fusionnés). */
export function watchLinks(uid, callback, onError) {
  let pub = null, meta = null;
  const emit = () => {
    if (!pub || !meta) return;
    const list = [];
    for (const [code, m] of meta) {
      const p = pub.get(code);
      if (!p) continue; // écriture en cours
      list.push({
        code,
        title: m.title || "",
        notes: m.notes || "",
        folderId: m.folderId || null,
        tags: Array.isArray(m.tags) ? m.tags : [],
        destination: m.destination || "",
        bioId: m.bioId || null,
        secretId: m.secretId || null,
        qr: m.qr || null,
        createdAt: m.createdAt || p.createdAt,
        updatedAt: m.updatedAt || p.updatedAt,
        mode: p.mode || "url",
        protected: !!p.protected,
        interstitial: !!p.interstitial,
        interstitialText: p.interstitialText || "",
        expiresAt: p.expiresAt || null,
        maxClicks: p.maxClicks ?? null,
        active: p.active !== false,
        clickCount: p.clickCount || 0,
        scanCount: p.scanCount || 0,
        lastClickAt: p.lastClickAt || null,
        collect: normalizeCollect(p.collect),
      });
    }
    callback(list);
  };
  const u1 = onSnapshot(query(collection(db, "links"), where("ownerId", "==", uid)), (s) => {
    pub = new Map(s.docs.map((d) => [d.id, d.data()]));
    emit();
  }, onError);
  const u2 = onSnapshot(query(collection(db, "linkMeta"), where("ownerId", "==", uid)), (s) => {
    meta = new Map(s.docs.map((d) => [d.id, d.data()]));
    emit();
  }, onError);
  return () => { u1(); u2(); };
}

/** État d'un lien pour l'affichage : actif, désactivé, expiré, limite atteinte. */
export function linkStatus(l) {
  if (!l.active) return { key: "off", label: "Désactivé" };
  const exp = l.expiresAt?.toDate ? l.expiresAt.toDate() : l.expiresAt;
  if (exp && exp.getTime() <= Date.now()) return { key: "expired", label: "Expiré" };
  if (l.maxClicks && (l.clickCount + l.scanCount) >= l.maxClicks) return { key: "limit", label: "Limite atteinte" };
  return { key: "on", label: "Actif" };
}

export async function isCodeAvailable(code) {
  if (!CODE_PATTERN.test(code) || RESERVED_CODES.has(code.toLowerCase())) return false;
  try {
    const snap = await getDoc(linkRef(code));
    return !snap.exists();
  } catch (err) {
    // Lien d'un autre compte, désactivé ou expiré : il existe, donc indisponible
    if (err.code === "permission-denied") return false;
    throw err;
  }
}

async function freeCode() {
  for (let i = 0; i < 8; i++) {
    const c = randomCode();
    if (await isCodeAvailable(c)) return c;
  }
  throw new Error("Impossible de trouver un code libre, réessayez.");
}

function publicFields(d) {
  const isBio = d.mode === "bio";
  return {
    mode: isBio ? "bio" : "url",
    destination: d.protected || isBio ? null : d.destination,
    bioId: d.protected || !isBio ? null : d.bioId,
    protected: !!d.protected,
    interstitial: !!d.interstitial,
    interstitialText: String(d.interstitialText || "").slice(0, 280),
    expiresAt: d.expiresAt ? Timestamp.fromDate(d.expiresAt) : null,
    maxClicks: d.maxClicks ? Math.floor(d.maxClicks) : null,
    active: d.active !== false,
    // Toujours une map (jamais null) : lue par les règles pour valider l'historique
    collect: normalizeCollect(d.collect),
  };
}

function metaFields(d) {
  const isBio = d.mode === "bio";
  return {
    title: String(d.title || "").slice(0, 120),
    notes: String(d.notes || "").slice(0, 1000),
    folderId: d.folderId || null,
    tags: [...new Set((d.tags || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 20),
    destination: isBio ? null : d.destination,
    bioId: isBio ? d.bioId : null,
    qr: d.qr || null,
  };
}

function secretFields(d) {
  return d.mode === "bio" ? { destination: null, bioId: d.bioId } : { destination: d.destination, bioId: null };
}

/**
 * Crée un lien. `data.code` peut contenir un code personnalisé, sinon un code aléatoire est tiré.
 * `password` est requis si data.protected. Renvoie { code, secretId }.
 */
export async function createLink(uid, data, password = "") {
  let code = (data.code || "").trim();
  if (code) {
    if (!(await isCodeAvailable(code))) throw new Error(`Le code « ${code} » est déjà pris ou invalide.`);
  } else {
    code = await freeCode();
  }
  if (data.protected && !password) throw new Error("Saisissez un mot de passe pour protéger ce lien.");
  const secretId = data.protected ? await secretIdFor(code, password) : null;

  const batch = writeBatch(db);
  batch.set(linkRef(code), {
    ownerId: uid, ...publicFields(data),
    clickCount: 0, scanCount: 0, lastClickAt: null,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  batch.set(metaRef(code), {
    ownerId: uid, ...metaFields(data), secretId,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  if (secretId) batch.set(secretRef(code, secretId), secretFields(data));
  await batch.commit();
  return { code, secretId };
}

/** Modifie un lien existant. Le code court ne change jamais : le lien partagé et le QR restent valables. */
export async function updateLink(previous, data, password = "") {
  const code = previous.code;
  let secretId = null;
  if (data.protected) {
    secretId = password ? await secretIdFor(code, password) : previous.secretId;
    if (!secretId) throw new Error("Saisissez un mot de passe pour protéger ce lien.");
  }
  const batch = writeBatch(db);
  batch.update(linkRef(code), { ...publicFields(data), updatedAt: serverTimestamp() });
  batch.update(metaRef(code), { ...metaFields(data), secretId, updatedAt: serverTimestamp() });
  if (previous.secretId && previous.secretId !== secretId) batch.delete(secretRef(code, previous.secretId));
  if (secretId) batch.set(secretRef(code, secretId), secretFields(data));
  await batch.commit();
  return secretId;
}

/** Duplique un lien (nouveau code). Un lien protégé est copié désactivé, sans mot de passe. */
export async function duplicateLink(uid, l) {
  const wasProtected = l.protected;
  const { code } = await createLink(uid, {
    ...l,
    code: "",
    title: l.title ? `${l.title} (copie)` : "",
    protected: false,
    active: wasProtected ? false : l.active,
    expiresAt: l.expiresAt?.toDate ? l.expiresAt.toDate() : l.expiresAt,
  });
  return { code, wasProtected };
}

/**
 * Modification en lot. patch peut contenir :
 * folderId, addTag, removeTag, active, expiresAt (Date|null), maxClicks (nombre|null), resetCounters
 */
export async function bulkUpdate(links, patch) {
  const chunks = [];
  for (let i = 0; i < links.length; i += 150) chunks.push(links.slice(i, i + 150));
  for (const chunk of chunks) {
    const batch = writeBatch(db);
    for (const l of chunk) {
      const meta = {}, pub = {};
      if ("folderId" in patch) meta.folderId = patch.folderId || null;
      if (patch.addTag) meta.tags = arrayUnion(patch.addTag.trim().toLowerCase());
      if (patch.removeTag) meta.tags = arrayRemove(patch.removeTag);
      if ("active" in patch) pub.active = !!patch.active;
      if ("expiresAt" in patch) pub.expiresAt = patch.expiresAt ? Timestamp.fromDate(patch.expiresAt) : null;
      if ("maxClicks" in patch) pub.maxClicks = patch.maxClicks ? Math.floor(patch.maxClicks) : null;
      if (patch.resetCounters) Object.assign(pub, { clickCount: 0, scanCount: 0 });
      if (Object.keys(meta).length) batch.update(metaRef(l.code), { ...meta, updatedAt: serverTimestamp() });
      if (Object.keys(pub).length) batch.update(linkRef(l.code), { ...pub, updatedAt: serverTimestamp() });
    }
    await batch.commit();
  }
}

/** Supprime des liens avec leur historique de clics. */
export async function deleteLinks(links) {
  for (const l of links) {
    // Historique d'abord : les règles vérifient le propriétaire sur le lien parent
    for (;;) {
      const snap = await getDocs(query(collection(db, "links", l.code, "clicks"), limit(400)));
      if (snap.empty) break;
      const b = writeBatch(db);
      snap.docs.forEach((d) => b.delete(d.ref));
      await b.commit();
      if (snap.size < 400) break;
    }
    const batch = writeBatch(db);
    if (l.secretId) batch.delete(secretRef(l.code, l.secretId));
    batch.delete(metaRef(l.code));
    batch.delete(linkRef(l.code));
    await batch.commit();
  }
}

/** Derniers clics / scans d'un lien. */
export async function fetchClicks(code, max = 1000) {
  const snap = await getDocs(query(collection(db, "links", code, "clicks"), orderBy("at", "desc"), limit(max)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** Clics de tous les liens d'un compte sur les N derniers jours (requête de groupe de collections). */
export async function fetchRecentClicks(uid, days = 30, max = 5000) {
  const since = Timestamp.fromDate(new Date(Date.now() - days * 86400000));
  const snap = await getDocs(query(
    collectionGroup(db, "clicks"),
    where("ownerId", "==", uid),
    where("at", ">=", since),
    orderBy("at", "desc"),
    limit(max),
  ));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
