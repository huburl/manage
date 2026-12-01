// Dossiers de l'utilisateur, stockés dans users/{uid} : { folders: [{ id, name, color }] }.
import { doc, onSnapshot, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase.js";
import { randomId } from "./utils.js";

export const FOLDER_COLORS = ["#1f4fe0", "#6b3fa0", "#1e8a5a", "#c2352b", "#b7791f", "#0f7b8a", "#5b6573"];
export const MAX_FOLDERS = 100;

export function watchFolders(uid, callback, onError) {
  return onSnapshot(doc(db, "users", uid), (snap) => {
    const list = snap.exists() && Array.isArray(snap.data().folders) ? snap.data().folders : [];
    callback(list);
  }, onError);
}

export function saveFolders(uid, folders) {
  const clean = folders.slice(0, MAX_FOLDERS).map((f) => ({
    id: String(f.id), name: String(f.name || "Sans nom").slice(0, 60), color: String(f.color || FOLDER_COLORS[0]),
  }));
  return setDoc(doc(db, "users", uid), { folders: clean, updatedAt: serverTimestamp() }, { merge: true });
}

export function newFolder(name, index = 0) {
  return { id: randomId(10), name: name.trim().slice(0, 60), color: FOLDER_COLORS[index % FOLDER_COLORS.length] };
}
