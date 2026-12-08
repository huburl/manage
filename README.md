# URLHub, gestionnaire (`huburl.github.io/manage`)

URLHub est réparti en **deux dépôts GitHub Pages** qui partagent le même projet Firebase :

| Dépôt | Adresse | Rôle |
|---|---|---|
| `manage` (celui-ci) | `https://huburl.github.io/manage/` | Application connectée : créer et modifier les liens, QR codes, pages de liens, statistiques. |
| `-` | `https://huburl.github.io/-/` | Lecteur public : ouvre les liens courts (`/-/CODE`) et affiche les pages de liens (`/-/@nom`). |

Les liens courts, QR codes et pages pointent tous vers le lecteur. Le gestionnaire n’est jamais exposé aux visiteurs.

Site statique en JavaScript natif (pas de framework, pas de build) + Firebase (Auth et Firestore uniquement).

## Fonctionnalités

- **Liens courts modifiables** : code aléatoire ou personnalisé, destination modifiable à tout moment, expiration, limite d’utilisations, mot de passe (destination chiffrée par SHA-256 du code + mot de passe), page d’avertissement, test sans compter de clic.
- **Une seule liste, typée** (section « Liens ») : liens courts, pages de liens et QR codes multi-usages y sont réunis. Chaque élément affiche son type ; des filtres par type (avec compteurs) s’ajoutent à la **barre de recherche** placée en tête de liste, qui cherche dans le nom, le code, la destination, les notes, les tags et le contenu des QR codes (nom du réseau, contact, lieu…, jamais une clé Wi-Fi). Raccourcis : `/` pour chercher, `n` pour créer. Le bouton « Nouveau » propose tous les types.
- **QR codes** : formes, couleurs, dégradés, logo, cadres ; exports SVG, PNG (jusqu’à 4096 px) et PDF vectoriel ; test de lecture réel.
- **QR codes multi-usages** (« Nouveau » → type), enregistrés dans la liste avec dossier, tags et notes, mêmes options de design et d’export que les autres QR codes (un modèle dédié par type) :

  | Type | Contenu encodé | Au scan |
  |---|---|---|
  | **Wi-Fi** | `WIFI:T:WPA;S:…;P:…;;` | rejoint le réseau (iOS, Android). Affichette A5 à imprimer. |
  | **Contact (vCard)** | vCard 3.0 : nom, organisation, fonction, téléphones, e-mail, site, adresse, note | propose d’ajouter le contact. Export `.vcf`. |
  | **Événement (ICS)** | `BEGIN:VEVENT` : titre, lieu, début/fin (ou journée entière), description, lien | propose d’ajouter à l’agenda. Export `.ics`. |
  | **E-mail** | `mailto:` avec objet et message | ouvre un e-mail pré-rempli. |
  | **SMS** | `SMSTO:numéro:message` | ouvre un SMS pré-rempli. |
  | **Position GPS** | lien Google Maps, Apple Plans, OpenStreetMap ou `geo:` | ouvre le point sur une carte. Coordonnées collées ou extraites d’un lien de carte, ou position actuelle de l’appareil. |

  Ces QR codes sont **statiques** : le contenu est dans le code lui-même, il n’y a ni lien court ni statistiques, et une modification demande de réimprimer. Pour une destination modifiable, utilisez un lien court.
- **Organisation** : dossiers et **sous-dossiers** (jusqu’à 6 niveaux), tags, recherche, filtres, tris, actions en lot, export CSV.
  - Création d’un dossier ou d’un sous-dossier depuis la barre latérale, depuis le dossier ouvert (« Nouveau sous-dossier ») ou **directement dans l’éditeur de lien** (bouton à côté du choix du dossier : le nouveau dossier est aussitôt sélectionné).
  - **Glisser-déposer** : à la souris, attrapez une ligne de lien et déposez-la sur un dossier (barre latérale, fil d’Ariane ou sous-dossiers affichés au-dessus de la liste). Au doigt, utilisez la poignée ⠿ de la ligne : la barre des dossiers s’ouvre automatiquement. Si le lien fait partie de la sélection, toute la sélection est déplacée. Les dossiers se déplacent de la même façon (souris) ou via « Renommer ou déplacer ». Un dossier replié s’ouvre quand on le survole ; Échap annule.
  - Un dossier affiche ses liens **et ceux de ses sous-dossiers** ; son compteur les inclut. Supprimer un dossier fait remonter son contenu d’un niveau, sans supprimer de lien.
- **Pages de liens (« link-in-bio »)**
  - **Page complète** à une adresse lisible : `https://huburl.github.io/-/@nom-de-la-page` (adresse proposée à partir du titre, modifiable, réservée par compte). Bouton « Partager », balises de partage, adresse canonique.
  - **Accessible par lien court / QR code** : la page s’affiche directement, sans redirection supplémentaire.
  - **Intégration sur un autre site** : « Partager et intégrer » génère le code `<iframe>` (largeur, hauteur, ajustement automatique de la hauteur, liens dans un nouvel onglet ou la fenêtre parente, fond transparent, coins arrondis) avec un aperçu en direct.
- **Connexion Google ou e-mail + mot de passe** : création de compte, e-mail de vérification, « mot de passe oublié ».
- **Liens de `one` et `paste`** : les secrets à usage unique et les pastes sont partagés par des liens courts du lecteur (`/-/CODE`). Ceux d’un compte apparaissent dans la liste avec le tag `one` ou `paste`. Pour un secret, la clé de déchiffrement n’est jamais dans le lien enregistré : elle voyage dans le fragment `#k=…` du lien partagé, que le lecteur recopie à la redirection.
- **Statistiques** : clics et scans séparés, histogrammes, appareils, provenance ; détail par lien et vue globale.
- **Collecte détaillée activable** (onglet « Données » de chaque lien, voir ci-dessous).
- **Page d’accueil** avec schéma interactif, mobile first, mode sombre, installable en PWA.

## Identité graphique

- **Logo** : le repère d’un QR code (carré outremer) dont le centre rose s’échappe : le code imprimé reste, sa destination change. `icons/logo.svg` s’éclaircit automatiquement en mode sombre ; `icons/favicon.svg` et les PNG utilisent la version sur pastille outremer.
- **Couleurs** : outremer `#2b2fd1` (marque, clics), rose `#ff4f8b` (scans, destination active), encre `#17183b`, papier `#f4f5fb`. Variante sombre dans les variables CSS.
- **Typographie** : Archivo (Google Fonts), chasse normale pour le texte, chasse large (`font-stretch: 125%`) pour les titres ; IBM Plex Mono pour les codes courts.
- **Mobile first** : styles de base pour le téléphone, `min-width` pour l’ordinateur. Navigation par onglets en bas d’écran, cibles tactiles de 44 px, champs en 16 px (pas de zoom iOS), fenêtres plein écran avec l’action principale sous le pouce.

## Données et RGPD

Par défaut, un clic n’enregistre **aucune donnée personnelle** : date, type d’appareil (déduit de l’écran), source (lien ou QR), domaine d’origine.

Chaque lien peut activer, option par option :

| Option | Données | Particularités |
|---|---|---|
| Appareil | système, navigateur, langue, écran (arrondi à 10 px), fuseau horaire | lu dans le navigateur |
| Localisation approximative | pays, région, ville | via un service de géolocalisation IP (`appSettings.geoEndpoint`) |
| Adresse IP tronquée | IPv4 `a.b.c.0`, IPv6 préfixe /48 | **l’IP complète n’est jamais stockée** |
| Position précise | latitude / longitude arrondies à ~1 km | autorisation du navigateur requise |

Garde-fous :

- **Consentement préalable** : dès qu’une option est active, le lecteur affiche un écran « Accepter / Refuser » (boutons de même poids) **avant** de lire quoi que ce soit. Refuser ne bloque jamais l’accès. Le choix peut être retenu 6 mois sur l’appareil.
- **Contrôle serveur** : les règles Firestore refusent tout champ détaillé non activé sur le lien, envoyé sans `consent: "granted"`, ou toute IP non tronquée.
- **Accès** : les données ne sont lisibles que par le propriétaire du lien.
- **Conservation** : chaque clic porte `purgeAt` (13 mois par défaut, `appSettings.statsRetentionDays`). Activez la politique TTL (voir Mise en place) pour que l’effacement soit automatique.
- **Service tiers** : la localisation et l’IP passent par `get.geojs.io`, qui voit l’adresse IP du visiteur. Si votre politique de sécurité l’exige, remplacez `geoEndpoint` par un service hébergé dans l’UE (il doit renvoyer du JSON avec CORS et les champs `ip`, `country`, `region`, `city`). Faites valider ce choix par votre DPO.
- Vous restez responsable du traitement : mentionnez-le dans votre politique de confidentialité.

## QR codes multi-usages et confidentialité

Les QR codes sont calculés dans le navigateur. Leur fiche est enregistrée dans `qrcodes/{id}`, **lisible par son seul propriétaire** (jamais par le lecteur public).

**Clé Wi-Fi** : c’est une donnée sensible, elle n’est **jamais enregistrée**.

- seuls le nom du réseau, le type de sécurité, l’option « réseau masqué » et le design sont gardés ; les règles Firestore refusent tout champ `password` sur un QR code Wi-Fi ;
- à la réouverture, la liste signale « Clé non enregistrée » et l’éditeur demande de la ressaisir avant d’afficher, d’exporter ou d’imprimer le code ;
- le champ est masqué par défaut, exclu de la saisie automatique, et vidé à la fermeture de l’éditeur, à la déconnexion et quand on quitte la page ; la recherche et l’export CSV ne l’utilisent jamais ;
- sous l’aperçu, le contenu encodé s’affiche avec la clé masquée ; l’affichette passe par un cadre d’impression caché, sans fichier intermédiaire.

Toute personne qui scanne un code Wi-Fi peut lire la clé : réservez-le à un réseau invités isolé du réseau interne, conformément à la politique de sécurité de votre organisation.

**Contacts, événements, e-mails, SMS** : ces contenus peuvent contenir des données personnelles (nom, téléphone, adresse). Ils restent privés dans le compte, mais un code imprimé est lisible par quiconque le scanne : n’y mettez que ce que la personne concernée accepte de diffuser.

**Position actuelle** : le bouton « Utiliser ma position actuelle » interroge la géolocalisation de l’appareil une seule fois, sur clic, et ne transmet rien d’autre que les coordonnées affichées dans le formulaire.

## Structure

```
manage/
├── index.html            # accueil + application (connexion, tableau de bord, éditeurs)
├── manifest.webmanifest
├── firebase.json         # déploiement des règles et index Firestore uniquement
├── .firebaserc
├── firestore.rules       # règles du projet (valent pour les deux dépôts)
├── firestore.indexes.json
├── css/
│   ├── style.css         # application et page d’accueil
│   └── bio.css           # aperçu des pages de liens          ⟷ partagé avec « - »
├── js/
│   ├── firebase-config.js # configuration + adresses des deux dépôts ⟷ partagé
│   ├── utils.js           # codes, SHA-256, URL, dates…          ⟷ partagé
│   ├── collect.js         # collecte détaillée et consentement   ⟷ partagé
│   ├── bio-render.js      # rendu des pages de liens             ⟷ partagé
│   ├── firebase.js  auth.js  links.js  folders.js  bios.js
│   ├── qr-render.js  qr-export.js  qr-designer.js  stats.js
│   ├── wifi.js            # contenu WIFI:, vérifications, affichette
│   ├── qrtypes.js         # types de QR multi-usages : champs, vérifications, contenu encodé
│   ├── qrcodes.js         # Firestore : qrcodes/{id} (privé, sans clé Wi-Fi)
│   └── app.js             # logique de l’application
└── icons/
```

**Fichiers partagés** : `js/firebase-config.js`, `js/utils.js`, `js/collect.js`, `js/bio-render.js` et `css/bio.css` doivent rester **identiques** dans les deux dépôts. Après une modification, recopiez-les dans `-`.

## Mise en place

### 1. GitHub

1. Créez l’organisation (ou le compte) **`huburl`**.
2. Créez le dépôt **`manage`**, poussez ce dossier, puis *Settings → Pages → Deploy from a branch → `main` / `(root)`*.
3. Créez le dépôt **`-`**, poussez le dossier du lecteur, et activez Pages de la même façon.
4. Vérifiez : `https://huburl.github.io/manage/` affiche l’accueil, `https://huburl.github.io/-/` affiche « Liens courts URLHub ».

Si GitHub refuse le nom de dépôt `-`, il existe une solution de repli. Créez le dépôt `huburl.github.io` (site racine de l’organisation) et placez le lecteur dans un dossier `-/`. Placez aussi une copie de `-/404.html` à la racine de ce dépôt : sur un site racine, c’est le `404.html` racine qui est servi.

### 2. Firebase (projet `urlhub-f4ef0`)

1. **Authentication → Sign-in method** : activer **Google** et **Email/Password** (connexion par
   e-mail et mot de passe, création de compte et « mot de passe oublié » depuis l’accueil). Gardez
   *Link accounts that use the same email* (réglage par défaut) : une adresse = un seul compte.
2. **Authentication → Settings → Authorized domains** : ajouter **`huburl.github.io`** (et `localhost` pour les tests).
3. **Firestore** : déployer les règles et les index depuis ce dossier (fichiers communs aux
   dépôts `manage`, `one` et `paste` : un seul jeu de règles par projet) :
   ```
   firebase deploy --only firestore:rules,firestore:indexes
   ```
4. **Effacement automatique (recommandé)** : Firestore → *Time-to-live* → *Create policy* → groupe de collections **`clicks`**, champ **`purgeAt`**.
5. Facultatif : restreindre la clé d’API aux référents `https://huburl.github.io/*` (Google Cloud Console) et activer App Check.

### 3. Adresses

Dans `js/firebase-config.js` (des deux dépôts) :

```js
shortBaseUrl: "https://huburl.github.io/-",      // lecteur
managerUrl:   "https://huburl.github.io/manage/", // gestionnaire
```

Dans le lecteur, `window.READER_BASE = "/-/"` (en tête de `index.html` **et** `404.html`) doit correspondre au chemin du lecteur.

## Modèle de données

- `users/{uid}` : `folders` (`[{ id, name, color, parentId }]`, `parentId` nul pour un dossier de premier niveau ; 100 dossiers au plus), `updatedAt`. L’arborescence est reconstruite dans le navigateur ; les anciens dossiers sans `parentId` restent au premier niveau, aucune migration ni changement de règles n’est nécessaire.
- `links/{code}` (**public**, lu par le lecteur) : `ownerId`, `mode` (`url`/`bio`), `destination`, `bioId`, `protected`, `interstitial`, `interstitialText`, `expiresAt`, `maxClicks`, `active`, `clickCount`, `scanCount`, `lastClickAt`, **`collect`** (`{ device, geo, ip, gps }`), `createdAt`, `updatedAt` ; pour un lien créé par `one` ou `paste` : `origin` (`one`/`paste`), et, s’il a été créé sans compte, `purgeAt` puis `claimToken` une fois rattaché à un compte.
- `linkMeta/{code}` (**privé**) : `title`, `notes`, `folderId`, `tags`, `destination`, `bioId`, `secretId`, `qr`…
- `links/{code}/secrets/{sha256}` : destination d’un lien protégé.
- `links/{code}/clicks/{id}` : `at`, `device`, `source`, `referrer`, `ownerId`, `code`, `purgeAt`, `consent` et, si accepté et activé : `os`, `browser`, `lang`, `screen`, `tz`, `country`, `region`, `city`, `ip` (tronquée), `lat`, `lng`.
- **`qrcodes/{id}`** (**privé**) : `ownerId`, `type` (`wifi`/`vcard`/`event`/`email`/`sms`/`geo`), `title`, `notes`, `folderId`, `tags`, `data` (champs du type, **jamais de clé Wi-Fi**), `qr` (design), dates. Aucun index composite nécessaire.
- `bios/{id}` : `ownerId`, `title`, `description`, `avatar`, `theme`, `items`, `published`, **`slug`**, dates.
- **`bioSlugs/{slug}`** : `{ ownerId, bioId }`, réservation publique de l’adresse `/@slug`.

## Lancer en local

Servez le **dossier parent** contenant `manage/` et `-/` pour reproduire les deux adresses :

```
npx serve ..        # puis http://localhost:3000/manage/
```

Pour tester le lecteur avec de vraies adresses `/-/CODE`, il faut un serveur qui renvoie `-/404.html` pour les chemins inconnus (comme GitHub Pages). Sinon, utilisez `http://localhost:3000/-/?c=CODE` et `?p=nom`. Pour que les liens générés pointent vers votre serveur local, videz temporairement `shortBaseUrl`.

## Limites connues

- **Statut 404** : sur GitHub Pages, `/-/CODE` et `/-/@nom` sont servis par `404.html`, donc avec un statut HTTP 404. Les navigateurs et lecteurs de QR fonctionnent normalement. Les aperçus de liens (Slack, WhatsApp, réseaux sociaux) n’afficheront pas de titre ni d’image, et les pages `/@nom` ne seront pas indexées par les moteurs de recherche. Pour cela, il faudrait un hébergement avec réécriture d’URL (Firebase Hosting, Netlify…).
- Pas d’en-têtes HTTP de sécurité sur GitHub Pages : l’application se protège elle-même contre l’affichage dans un cadre (script), et les pages de liens restent intégrables par conception.
- Compteurs incrémentés depuis le navigateur du visiteur : falsifiables par un script qui connaît le code (seule une fonction serveur l’empêcherait).
- Tentatives de mot de passe ralenties côté page seulement.
- `BarcodeDetector` (test de lecture du QR) absent de Firefox et de Safari sur ordinateur.
- Dépendances CDN : `qrcode-generator` 1.4.4, `jspdf` 2.5.1, `svg2pdf.js` 2.2.3, SDK Firebase 10.12.2, Google Fonts, et `get.geojs.io` si la localisation ou l’IP est activée.
