// Connexion Firebase Auth : Google OU adresse e-mail + mot de passe.
// FICHIER PARTAGÉ : identique dans « manage », « one » et « paste ».
import {
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  onAuthStateChanged, signOut,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail,
  sendEmailVerification, updateProfile,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { auth } from "./firebase.js";

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

/** Longueur minimale imposée côté navigateur (Firebase n'exige que 6 caractères). */
export const MIN_PASSWORD_LENGTH = 10;

export function watchAuth(callback) {
  getRedirectResult(auth).catch(() => {});
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle() {
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    // Fenêtre bloquée (navigateurs mobiles, PWA) : on bascule en redirection
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment",
      "auth/cancelled-popup-request"].includes(err.code)) {
      await signInWithRedirect(auth, provider);
      return;
    }
    if (err.code === "auth/popup-closed-by-user") return;
    throw err;
  }
}

/** Connexion par e-mail et mot de passe. */
export function signInWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, String(email).trim(), password);
}

/**
 * Création d'un compte e-mail + mot de passe. Un e-mail de vérification est envoyé (sans
 * bloquer la connexion : les données restent de toute façon propres au compte).
 */
export async function signUpWithEmail(email, password, displayName = "") {
  if (String(password).length < MIN_PASSWORD_LENGTH) {
    throw Object.assign(new Error("weak"), { code: "auth/weak-password" });
  }
  const cred = await createUserWithEmailAndPassword(auth, String(email).trim(), password);
  if (displayName.trim()) await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 80) }).catch(() => {});
  await sendEmailVerification(cred.user).catch(() => {});
  return cred.user;
}

/** Envoie l'e-mail de réinitialisation (ou de création) du mot de passe. */
export function resetPassword(email) {
  return sendPasswordResetEmail(auth, String(email).trim());
}

export function logout() {
  return signOut(auth);
}

/** Message d'erreur lisible (en français) pour une erreur Firebase Auth. */
export function authErrorMessage(err) {
  const code = err?.code || "";
  const map = {
    "auth/invalid-email": "Adresse e-mail invalide.",
    "auth/missing-email": "Saisissez votre adresse e-mail.",
    "auth/missing-password": "Saisissez votre mot de passe.",
    "auth/invalid-credential": "E-mail ou mot de passe incorrect.",
    "auth/invalid-login-credentials": "E-mail ou mot de passe incorrect.",
    "auth/wrong-password": "E-mail ou mot de passe incorrect.",
    "auth/user-not-found": "E-mail ou mot de passe incorrect.",
    "auth/user-disabled": "Ce compte a été désactivé.",
    "auth/email-already-in-use": "Un compte existe déjà avec cette adresse (peut-être via Google). Connectez-vous, ou utilisez « Mot de passe oublié » pour définir un mot de passe.",
    "auth/weak-password": `Mot de passe trop faible : ${MIN_PASSWORD_LENGTH} caractères minimum.`,
    "auth/too-many-requests": "Trop de tentatives. Patientez quelques minutes avant de réessayer.",
    "auth/network-request-failed": "Connexion réseau impossible. Vérifiez votre accès à Internet.",
    "auth/operation-not-allowed": "Ce mode de connexion n’est pas activé : Firebase → Authentication → Sign-in method → Email/Password.",
    "auth/unauthorized-domain": "Ce domaine n’est pas autorisé : ajoutez-le dans Firebase → Authentication → Settings → Authorized domains.",
  };
  return map[code] || "Connexion impossible : " + (err?.message || code || "erreur inconnue");
}
