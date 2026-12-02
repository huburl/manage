// Accès Firestore pour les QR codes statiques (Wi-Fi, contact, événement, e-mail, SMS, position).
//
// qrcodes/{id}   document PRIVÉ, lisible par son seul propriétaire :
//                { ownerId, type, title, notes, folderId, tags, data, qr, createdAt, updatedAt }
//
// Le contenu est encodé directement dans le QR code : il n'y a ni lien court ni statistiques.
// La clé d'un réseau Wi-Fi n'est jamais écrite (storedData l'exclut, les règles la refusent).
import {
  collection, doc, onSnapshot, query, where, writeBatch, serverTimestamp, arrayUnion, arrayRemove,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase.js";
import { randomId } from "./utils.js";
import { QR_TYPES, storedData } from "./qrtypes.js";

const qrRef = (id) => doc(db, "qrcodes", id);

export function watchQrCodes(uid, callback, onError) {
  return onSnapshot(query(collection(db, "qrcodes"), where("ownerId", "==", uid)), (s) => {
    callback(s.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((q) => QR_TYPES[q.type])
      .map((q) => ({
        id: q.id,
        type: q.type,
        title: q.title || "",
        notes: q.notes || "",
        folderId: q.folderId || null,
        tags: Array.isArray(q.tags) ? q.tags : [],
        data: { ...QR_TYPES[q.type].empty, ...(q.data || {}) },
        qr: q.qr || null,
        createdAt: q.createdAt || null,
        updatedAt: q.updatedAt || null,
      })));
  }, onError);
}

function fields(d) {
  return {
    type: d.type,
    title: String(d.title || "").slice(0, 120),
    notes: String(d.notes || "").slice(0, 1000),
    folderId: d.folderId || null,
    tags: [...new Set((d.tags || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 20),
    data: storedData(d.type, d.data || {}),
    qr: d.qr || null,
  };
}

/** Crée (sans id) ou remplace (avec id) un QR code. Renvoie son id. */
export async function saveQrCode(uid, d) {
  const id = d.id || randomId(20);
  const batch = writeBatch(db);
  if (d.id) {
    batch.update(qrRef(id), { ...fields(d), updatedAt: serverTimestamp() });
  } else {
    batch.set(qrRef(id), { ownerId: uid, ...fields(d), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
  await batch.commit();
  return id;
}

export async function duplicateQrCode(uid, q) {
  return saveQrCode(uid, { ...q, id: null, title: q.title ? `${q.title} (copie)` : "" });
}

/** Modification en lot : folderId, addTag, removeTag. */
export async function bulkUpdateQrCodes(list, patch) {
  for (let i = 0; i < list.length; i += 400) {
    const batch = writeBatch(db);
    for (const q of list.slice(i, i + 400)) {
      const p = {};
      if ("folderId" in patch) p.folderId = patch.folderId || null;
      if (patch.addTag) p.tags = arrayUnion(patch.addTag.trim().toLowerCase());
      if (patch.removeTag) p.tags = arrayRemove(patch.removeTag);
      if (Object.keys(p).length) batch.update(qrRef(q.id), { ...p, updatedAt: serverTimestamp() });
    }
    await batch.commit();
  }
}

export async function deleteQrCodes(list) {
  for (let i = 0; i < list.length; i += 400) {
    const batch = writeBatch(db);
    list.slice(i, i + 400).forEach((q) => batch.delete(qrRef(q.id)));
    await batch.commit();
  }
}
