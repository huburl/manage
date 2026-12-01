// Dossiers de l'utilisateur, stockés dans users/{uid} :
// { folders: [{ id, name, color, parentId }] }  (parentId null = dossier racine).
// L'arborescence est reconstruite côté navigateur ; un parentId inconnu ou formant une boucle
// est traité comme « racine », ce qui garde l'affichage cohérent même avec des données anciennes.
import { doc, onSnapshot, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase.js";
import { randomId } from "./utils.js";

export const FOLDER_COLORS = ["#2b2fd1", "#c2185b", "#1e8a5a", "#c2352b", "#b7791f", "#0f7b8a", "#5b6573"];
export const MAX_FOLDERS = 100;
export const MAX_DEPTH = 6; // niveaux d'imbrication, dossier racine compris

export function watchFolders(uid, callback, onError) {
  return onSnapshot(doc(db, "users", uid), (snap) => {
    const list = snap.exists() && Array.isArray(snap.data().folders) ? snap.data().folders : [];
    callback(list.map((f) => ({ ...f, parentId: f.parentId || null })));
  }, onError);
}

export function saveFolders(uid, folders) {
  const clean = folders.slice(0, MAX_FOLDERS).map((f) => ({
    id: String(f.id),
    name: String(f.name || "Sans nom").slice(0, 60),
    color: String(f.color || FOLDER_COLORS[0]),
    parentId: f.parentId ? String(f.parentId) : null,
  }));
  return setDoc(doc(db, "users", uid), { folders: clean, updatedAt: serverTimestamp() }, { merge: true });
}

export function newFolder(name, index = 0, parent = null) {
  return {
    id: randomId(10),
    name: name.trim().slice(0, 60),
    // Un sous-dossier reprend la couleur de son parent : la famille se lit d'un coup d'œil
    color: parent?.color || FOLDER_COLORS[index % FOLDER_COLORS.length],
    parentId: parent?.id || null,
  };
}

// ---------------------------------------------------------------- arborescence

/** Index de l'arborescence : parents valides, enfants triés, profondeur, chemins. */
export function folderTree(folders) {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const rawParent = (id) => {
    const p = byId.get(id)?.parentId;
    return p && byId.has(p) && p !== id ? p : null;
  };
  const parent = new Map();
  for (const f of folders) {
    let p = rawParent(f.id);
    // Boucle (A → B → A) : le dossier pris dans la boucle est rattaché à la racine
    const seen = new Set([f.id]);
    for (let cur = p; cur; cur = rawParent(cur)) {
      if (seen.has(cur)) { if (cur === f.id) p = null; break; }
      seen.add(cur);
    }
    parent.set(f.id, p);
  }
  const children = new Map([[null, []]]);
  for (const f of folders) children.set(f.id, []);
  for (const f of folders) children.get(parent.get(f.id)).push(f);
  for (const list of children.values()) list.sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));

  const depth = (id) => { let d = 0; for (let p = parent.get(id); p; p = parent.get(p)) d++; return d; };
  const ancestors = (id) => { const out = []; for (let p = parent.get(id); p; p = parent.get(p)) out.unshift(byId.get(p)); return out; };
  const descendants = (id) => {
    const out = [];
    const walk = (x) => children.get(x)?.forEach((c) => { out.push(c); walk(c.id); });
    walk(id);
    return out;
  };
  const height = (id) => 1 + Math.max(0, ...(children.get(id) || []).map((c) => height(c.id)));
  const path = (id, sep = " › ") => [...ancestors(id), byId.get(id)].filter(Boolean).map((f) => f.name).join(sep);
  /** Parcours en profondeur : [{ folder, depth }] dans l'ordre d'affichage. */
  const flat = (skip = () => false) => {
    const out = [];
    const walk = (pid, d) => (children.get(pid) || []).forEach((f) => {
      out.push({ folder: f, depth: d });
      if (!skip(f)) walk(f.id, d + 1);
    });
    walk(null, 0);
    return out;
  };
  return { byId, parentOf: (id) => parent.get(id) ?? null, children: (id) => children.get(id) || [], depth, ancestors, descendants, height, path, flat };
}
