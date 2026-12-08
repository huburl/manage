// Configuration Firebase de la famille huburl.
// FICHIER PARTAGÉ : il doit rester identique dans les quatre dépôts (« manage », « - », « one », « paste »).
// Ces valeurs sont publiques par conception : la sécurité repose sur firestore.rules.
// Console Firebase → Paramètres du projet → Vos applications → SDK setup and configuration (Config).
export const firebaseConfig = {
  apiKey: "AIzaSyBDho2buqxiFTZI-UCXjB7CWJS0obniQyU",
  authDomain: "urlhub-f4ef0.firebaseapp.com",
  projectId: "urlhub-f4ef0",
  storageBucket: "urlhub-f4ef0.firebasestorage.app",
  messagingSenderId: "193468099188",
  appId: "1:193468099188:web:2772e8d637042098e5bf21",
};

// Réglages communs aux quatre applications.
export const appSettings = {
  // ---- Adresses des dépôts (sans « / » final, sauf managerUrl) ----
  // Adresse du LECTEUR (dépôt « - ») : base des liens courts, des QR codes et des pages /@nom.
  // Doit correspondre à READER_BASE dans index.html / 404.html du lecteur.
  shortBaseUrl: "https://huburl.github.io/-",
  readerUrl: "https://huburl.github.io/-",
  // Adresse du GESTIONNAIRE (dépôt « manage »).
  managerUrl: "https://huburl.github.io/manage/",
  // Adresses de « one » (secrets à usage unique) et « paste » (pastebin).
  // ⚠️ Si vous les changez, mettez aussi à jour la fonction isHuburlTarget() de firestore.rules.
  oneUrl: "https://huburl.github.io/one",
  pasteUrl: "https://huburl.github.io/paste",

  // Longueur des codes aléatoires des liens courts (5 à 10).
  codeLength: 6,

  // ---- Conservation ----
  // Éléments créés SANS compte dans « one » et « paste » : supprimés au plus tard après ce
  // nombre de jours (GitHub Action « purge-anonymous » + politique TTL Firestore). La même
  // limite est imposée par firestore.rules : ne la modifiez pas ici seulement.
  anonymousRetentionDays: 5,
  // Purge des éléments jamais consultés (politique TTL Firestore, voir README).
  defaultRetentionDays: 30,

  // ---- Collecte détaillée des liens courts (désactivée par défaut, à activer lien par lien) ----
  // Service de géolocalisation par adresse IP, appelé depuis le navigateur du visiteur
  // UNIQUEMENT après son consentement et seulement si « Localisation » ou « Adresse IP » est activé.
  // Doit répondre en JSON avec CORS. Remplacez-le par un service hébergé dans l'UE si votre
  // politique de sécurité l'exige (voir README de « manage », section « Données et RGPD »).
  geoEndpoint: "https://get.geojs.io/v1/ip/geo.json",
  // Durée de conservation des clics (jours). 395 j = 13 mois, durée recommandée par la CNIL.
  statsRetentionDays: 395,
};
