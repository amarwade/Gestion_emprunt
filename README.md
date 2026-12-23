# EduLoan : gestion des prêts de PC

EduLoan est une application web de gestion des prêts de PC portables dans un établissement :
- les étudiants consultent le catalogue et sa disponibilité réelle, déposent une demande de prêt et suivent son statut ;
- un administrateur gère les comptes, traite les demandes et réinitialise les mots de passe oubliés.

Stack : Node.js 20.12+, Express 4 et SQLite. Le frontend est en HTML, CSS et JavaScript, sans framework ; le serveur sert les pages et l'API sur la même origine.

## Aperçu

![Espace étudiant : suivi de la demande en cours et PC disponibles](docs/captures/espace-etudiant.webp)
<p align="center"><sub>Espace étudiant : suivi de la demande en cours et PC disponibles</sub></p>

<table>
<tr>
<td width="33%" valign="top"><a href="docs/captures/admin-statistiques.webp"><img src="docs/captures/admin-statistiques.webp" alt="Administration : statistiques du parc et des demandes" width="100%"></a><br><sub>Administration : statistiques du parc et des demandes</sub></td>
<td width="33%" valign="top"><a href="docs/captures/admin-demandes.webp"><img src="docs/captures/admin-demandes.webp" alt="Administration : traitement des demandes de prêt" width="100%"></a><br><sub>Administration : traitement des demandes de prêt</sub></td>
<td width="33%" valign="top"><a href="docs/captures/accueil.webp"><img src="docs/captures/accueil.webp" alt="Page d'accueil avec l'état du parc" width="100%"></a><br><sub>Page d'accueil avec l'état du parc</sub></td>
</tr>
</table>

## Sommaire

- [Démarrage rapide](#démarrage-rapide)
- [Fonctionnalités](#fonctionnalités)
- [Architecture](#architecture)
- [Configuration](#configuration)
- [Données et règles métier](#données-et-règles-métier)
- [API](#api)
- [Sécurité](#sécurité)
- [Tests et intégration continue](#tests-et-intégration-continue)
- [Docker](#docker)
- [Mise en production : check-list](#mise-en-production--check-list)
- [Scénario de démonstration](#scénario-de-démonstration)
- [Limites connues](#limites-connues)

## Démarrage rapide

Prérequis : Node.js 20.12 ou plus récent (npm est fourni avec).

```bash
cd Gestion_emprunt
npm install
cp .env.example .env        # sous Windows : copy .env.example .env
```

Dans `.env`, renseignez au minimum `ADMIN_STUDENT_ID` (7 chiffres) et `ADMIN_PASSWORD` (8 caractères minimum) : ce compte administrateur est créé au premier démarrage.

Ensuite :

```bash
npm start
```

Ouvrez <http://localhost:3000>. Le fichier `.env` est lu au démarrage ; une variable déjà définie dans l'environnement reste prioritaire. La base SQLite (`data/eduloan.sqlite`) et ses tables sont créées automatiquement.

| Commande | Effet |
| --- | --- |
| `npm start` | démarre le serveur |
| `npm run dev` | démarre le serveur et le relance à chaque modification (`node --watch`) |
| `npm test` | lance les tests d'intégration sur une base temporaire |

> **Windows** : si PowerShell bloque `npm.ps1`, utilisez `npm.cmd` à la place de `npm`.

## Fonctionnalités

### Étudiant

- inscription avec un identifiant à 7 chiffres (celui de la carte étudiante) ;
- connexion et déconnexion ;
- catalogue de six PC avec leur statut réel (disponible, demande en attente, emprunté), filtres et recherche ;
- demande de prêt pour un PC disponible, avec un motif (5 à 300 caractères) et une durée (1 à 60 jours) ;
- suivi de ses demandes et de son emprunt en cours ;
- « Mot de passe oublié » : la demande est transmise à l'administrateur.

### Administrateur

- création de comptes, étudiants ou administrateurs ;
- liste des comptes, sans aucun mot de passe affiché ;
- repérage des demandes de réinitialisation, puis attribution d'un mot de passe provisoire ;
- traitement des demandes de prêt : accepter, refuser, puis clôturer au retour du matériel.

### Mot de passe oublié

L'application n'envoie pas d'e-mails. La réinitialisation se fait donc ainsi :

1. l'étudiant saisit son identifiant, son nom et son prénom ;
2. si ces informations correspondent à un compte, une demande est enregistrée ;
3. dans tous les cas, la réponse affichée est la même, pour ne pas révéler quels comptes existent ;
4. l'administrateur voit le badge « Réinitialisation demandée » et définit un mot de passe provisoire ;
5. il communique ce mot de passe à l'étudiant en main propre ;
6. les sessions ouvertes de l'étudiant sont alors fermées.

## Architecture

```text
Gestion_emprunt/
├── server.js                  # Point d'entrée : configuration, migrations, démarrage
├── src/
│   ├── app.js                 # Application Express : sécurité, pages protégées, API
│   ├── catalog.js             # Catalogue des PC (source unique, servie par /api/pcs)
│   ├── db.js                  # Accès SQLite (promesses) et migrations
│   ├── session-store.js       # Sessions persistées dans SQLite
│   └── validation.js          # Règles de validation partagées
├── data/
│   ├── migrations/            # Schéma SQL versionné (appliqué au démarrage)
│   └── eduloan.sqlite         # Base locale (créée automatiquement, non versionnée)
├── public/                    # Seul dossier servi au navigateur
│   ├── *.html                 # Accueil, connexion, inscription, espace étudiant, demande, admin
│   ├── js/  css/  assets/
├── tests/api.test.js          # Tests d'intégration (node:test)
├── Dockerfile  docker-compose.yml  .env.example
└── .github/workflows/ci.yml   # Tests + build et contrôle de l'image Docker
```

Le flux d'une demande de prêt est le suivant :
1. le formulaire envoie la demande à `POST /api/emprunts` ;
2. le serveur valide les données (session, PC du catalogue, motif, durée) ;
3. il vérifie les règles métier (une seule demande active par étudiant et par PC) ;
4. il enregistre la demande dans SQLite ;
5. l'espace étudiant et l'administration relisent ensuite l'API.

Le serveur protège les pages `espace-etudiant`, `demande-pret` et `admin` : sans session, il redirige vers la connexion ; un étudiant qui ouvre la page admin reçoit une erreur 403.

## Configuration

Toutes les options passent par des variables d'environnement ; `.env.example` les documente.

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `NODE_ENV` | — | `production` active : `SESSION_SECRET` obligatoire, cookie `Secure`, HSTS, `TRUST_PROXY=1` |
| `SESSION_SECRET` | secret de dev | Signature des cookies, 32 caractères minimum, **obligatoire en production** |
| `ADMIN_STUDENT_ID`, `ADMIN_PASSWORD` | — | Premier administrateur, créé seulement s'il n'en existe aucun |
| `ADMIN_NOM`, `ADMIN_PRENOM` | Administrateur / EduLoan | Identité de ce compte |
| `PORT` | `3000` | Port d'écoute |
| `DB_FILE` | `data/eduloan.sqlite` | Fichier SQLite |
| `TRUST_PROXY` | `1` en production, sinon désactivé | Nombre de proxys de confiance (adresse IP réelle, cookie `Secure`) |
| `COOKIE_SECURE` | `true` en production | Mettre `false` seulement pour tester en HTTP |
| `RATE_LIMIT_LOGIN` | `10` / 15 min | Tentatives de connexion par adresse IP |
| `RATE_LIMIT_REGISTER` | `20` / h | Inscriptions par adresse IP |
| `RATE_LIMIT_RESET` | `10` / h | Demandes de réinitialisation par adresse IP |

Pour générer un secret :

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Données et règles métier

Le schéma est défini par les migrations de `data/migrations/`. Elles sont appliquées dans l'ordre au démarrage, chacune dans une transaction, et inscrites dans `schema_migrations`.

| Table | Contenu |
| --- | --- |
| `students` | comptes (`student_id` unique, mot de passe haché avec bcrypt, rôle `etudiant` ou `admin`) |
| `loans` | demandes et prêts |
| `password_reset_requests` | demandes de réinitialisation et date de traitement |
| `sessions` | sessions ouvertes |

| Statut | Signification | PC affiché comme |
| --- | --- | --- |
| `en_attente` | demande déposée, à traiter | demande en attente (réservé) |
| `en_cours` | prêt accepté, matériel remis | emprunté |
| `refusee` | demande refusée | disponible |
| `terminee` | matériel rendu | disponible |

Transitions possibles pour l'administrateur : `en_attente → en_cours | refusee`, puis `en_cours → terminee`. Aucun retour en arrière n'est possible.

Les règles « une seule demande active par étudiant » et « une seule demande active par PC » sont vérifiées par l'API. Des index uniques partiels les garantissent aussi en base, même si deux requêtes arrivent en même temps.

Pour modifier le catalogue, éditez `src/catalog.js`. Les images vont dans `public/assets/images/`.

**Sauvegarde** : la base tient dans un seul fichier. Copiez-le serveur arrêté, ou utilisez `sqlite3 eduloan.sqlite ".backup sauvegarde.sqlite"`.

## API

Toutes les réponses sont en JSON, au format `{ success, data?, message?, error? }`.

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | public | état du serveur et de la base |
| `POST` | `/api/login` | public | `{ student_id, password }` : ouvre une session |
| `POST` | `/api/logout` | public | ferme la session |
| `GET` | `/api/check-session` | public | session active et profil |
| `POST` | `/api/inscription` | public | `{ nom, prenom, student_id, password }` : crée un compte étudiant (409 si l'identifiant existe) |
| `POST` | `/api/forgot-password` | public | `{ student_id, nom, prenom }` : enregistre une demande ; réponse identique dans tous les cas |
| `GET` | `/api/pcs` | public | catalogue avec statut de chaque PC |
| `GET` | `/api/mes-emprunts` | étudiant | demandes de l'étudiant connecté |
| `POST` | `/api/emprunts` | étudiant | `{ pc_id, motif, duree_jours }` : 201, ou 409 si une demande active existe |
| `GET` | `/api/admin/accounts` | admin | comptes, avec `reset_requested` |
| `POST` | `/api/admin/accounts` | admin | `{ nom, prenom, student_id, password, role }` |
| `POST` | `/api/admin/accounts/:id/password` | admin | `{ password }` : réinitialise et ferme les sessions de l'étudiant |
| `GET` | `/api/admin/emprunts` | admin | toutes les demandes, avec étudiant et PC |
| `PATCH` | `/api/admin/emprunts/:id` | admin | `{ statut }` : 409 si la transition est interdite |

L'identité de l'étudiant vient toujours de la session, jamais du corps de la requête.

## Sécurité

- Seul le dossier `public/` est servi : le code, la base et la configuration ne sont pas accessibles depuis le navigateur.
- Les mots de passe sont hachés avec bcrypt (coût 12). Les hash ne sont jamais renvoyés au navigateur.
- Le message d'erreur de connexion est le même que le compte existe ou non, et le temps de réponse est comparable dans les deux cas.
- La session est régénérée à chaque connexion. Le cookie est `httpOnly`, `SameSite=Lax` et `Secure` en production. Les sessions sont persistées dans SQLite.
- Les tentatives sont limitées par adresse IP sur la connexion, l'inscription et la réinitialisation.
- En-têtes de sécurité :
  - CSP stricte (aucun script inline) ;
  - `X-Frame-Options: DENY`, `nosniff` ;
  - HSTS en production.
- Toutes les entrées sont validées côté serveur (types, formats, longueurs). Une erreur inattendue renvoie un 500 générique, sans détail technique.

## Tests et intégration continue

```bash
npm test
```

Les tests créent une base SQLite temporaire avec des comptes fictifs, démarrent l'application sur un port libre et vérifient notamment :
- que les fichiers internes ne sont pas exposés ;
- que le hash stocké n'est pas accepté comme mot de passe ;
- que le message d'erreur de connexion est le même dans tous les cas ;
- que les entrées malformées ne font pas planter le serveur ;
- la validation de l'inscription ;
- le parcours complet de réinitialisation ;
- le statut des PC, les doublons et les transitions de prêt ;
- les droits d'accès admin et étudiant.

La CI GitHub Actions (`.github/workflows/ci.yml`) :
- lance les tests sous Node 20 et 22 ;
- construit l'image Docker ;
- vérifie que le conteneur répond sur `/api/health` sans exposer de fichiers internes.

## Docker

```bash
cp .env.example .env   # renseigner SESSION_SECRET, ADMIN_STUDENT_ID, ADMIN_PASSWORD
docker compose up --build
```

- Image `node:22-trixie-slim` (Debian 13, dont la glibc est assez récente pour le module natif de sqlite3), exécutée par un utilisateur non root, avec un `HEALTHCHECK` sur `/api/health`.
- La base est stockée dans le volume nommé `eduloan-data`, qui survit aux redémarrages et aux reconstructions.
- `docker compose down` arrête le conteneur et conserve les données ; `docker compose down -v` **efface** la base.
- En local, le cookie n'est pas marqué `Secure` (`COOKIE_SECURE=false` dans `docker-compose.yml`). Derrière HTTPS, mettez `COOKIE_SECURE=true`.

## Mise en production : check-list

- [ ] `NODE_ENV=production` et un `SESSION_SECRET` aléatoire d'au moins 32 caractères.
- [ ] Service servi uniquement en HTTPS ; `TRUST_PROXY` correspond au nombre de proxys devant l'application.
- [ ] Le fichier SQLite est sur un **disque persistant**, avec des sauvegardes régulières.
- [ ] Premier administrateur créé, son mot de passe changé, `ADMIN_PASSWORD` retiré de l'environnement.
- [ ] Aucun compte de démonstration ni donnée réelle dans le dépôt.
- [ ] Une seule instance : SQLite et la limitation de débit en mémoire ne se partagent pas entre plusieurs instances.

## Scénario de démonstration

1. Montrer la page d'accueil, puis créer un compte étudiant fictif.
2. Se connecter : le catalogue affiche la disponibilité réelle de chaque PC.
3. Ouvrir la fiche d'un PC disponible, puis « Faire une demande » : le PC est présélectionné.
4. Envoyer la demande et montrer la référence. De retour dans l'espace étudiant, le PC est « Demande en attente » et la demande apparaît dans « Mes emprunts ».
5. Tenter une seconde demande : elle est refusée (une seule demande active).
6. Dans une autre fenêtre de navigation privée, se connecter en administrateur et accepter la demande. Le PC passe à « Emprunté » et l'emprunt apparaît « en cours » chez l'étudiant.
7. Clôturer le prêt : le PC redevient disponible.
8. Faire « Mot de passe oublié » pour un étudiant, puis montrer le badge côté admin et la réinitialisation.

Point à souligner : une **demande** réserve le PC, mais l'étudiant n'a le matériel qu'une fois le prêt **accepté** (`en_cours`).

## Limites connues

- Pas d'envoi d'e-mails : la réinitialisation passe par l'administrateur.
- SQLite et la limitation de débit en mémoire supposent une seule instance du serveur.
- Le catalogue est défini dans le code (`src/catalog.js`) : il n'y a pas d'interface de gestion du parc.
- L'inscription est ouverte à toute personne qui connaît un identifiant libre à 7 chiffres ; aucun référentiel étudiant n'est vérifié.
- Pas de rappel automatique à l'échéance du prêt.
