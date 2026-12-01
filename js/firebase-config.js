// Configuration Firebase de URLHub.
// FICHIER PARTAGÉ : il doit être identique dans les deux dépôts (« manage » et « - »).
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

// Réglages de l'application.
export const appSettings = {
  // Adresse du LECTEUR (dépôt « - ») : base des liens courts, des QR codes et des pages /@nom.
  // Sans « / » final. Doit correspondre à READER_BASE dans index.html / 404.html du lecteur.
  shortBaseUrl: "https://huburl.github.io/-",
  // Adresse du GESTIONNAIRE (dépôt « manage »), utilisée par le lecteur pour son lien « Gérer mes liens ».
  managerUrl: "https://huburl.github.io/manage/",
  // Longueur des codes aléatoires générés (5 à 10).
  codeLength: 6,

  // ---- Collecte détaillée (désactivée par défaut, à activer lien par lien) ----
  // Service de géolocalisation par adresse IP, appelé depuis le navigateur du visiteur
  // UNIQUEMENT après son consentement et seulement si « Localisation » ou « Adresse IP » est activé.
  // Doit répondre en JSON avec CORS. Remplacez-le par un service hébergé dans l'UE si votre
  // politique de sécurité l'exige (voir README, section « Données et RGPD »).
  geoEndpoint: "https://get.geojs.io/v1/ip/geo.json",
  // Durée de conservation des clics (jours). 395 j = 13 mois, durée recommandée par la CNIL
  // pour la mesure d'audience. Effective avec la politique TTL Firestore décrite dans le README.
  statsRetentionDays: 395,
};
