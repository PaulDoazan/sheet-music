# Solfabox

Apprendre à lire la musique, puis écrire, écouter et exporter des partitions.

**Accueil** : deux entrées, Lecture et Écriture, plus un ⚙ Réglages pour exporter / importer toutes ses données (réglages, records, partitions).

**Brique 1 — Lecture de notes** : clé de Sol, de Fa ou les deux ; on règle la tessiture (étendue des notes jouées) et le saut maximal entre deux notes, puis on nomme un maximum de notes dans le temps choisi (+1 juste, −1 fausse, score jamais négatif). **Mode accord** : des accords (2 à 10 notes, sur une portée ou à cheval sur les deux), seuls ou mêlés aux notes isolées, à nommer de la plus grave à la plus aiguë (une note ratée, on passe à celle du dessus) ; on règle le nombre de notes, l'écart maximal entre deux notes voisines et le type (accords cohérents — parfaits ou de septième — ou libres, dissonances comprises). Un record est gardé par combinaison de réglages. Pensé d'abord pour mobile en paysage.

**Brique 2 — Écriture** : partitions à 1–5 portées (chœur SATB, SSATB, mélodie, piano), présentées en lignes de 4 mesures (＋ pour en ajouter en haut, entre deux lignes ou en bas ; barres de mesure déplaçables au doigt). On pose la mélodie en touchant la portée (aperçu à gauche du doigt, glisser pour ajuster), puis on donne le rythme aux points (ronde → double croche, enchaînement automatique). Rien n'est corrigé automatiquement : « Vérifier le rythme » signale en rouge les mesures incomplètes ou trop pleines. Armure jusqu'à 4 ♯/♭, dièses/bémols/bécarres, sélection multiple, annuler/rétablir ; écoute à tempo réglable avec muet/solo par voix ; export MIDI. Sauvegarde automatique dans le navigateur.

▶ **Jouer / écrire** : https://<ton-domaine>/ (transitoire : https://pauldoazan.github.io/sheet-music/)

## Stack

- Vue 3 + TypeScript + Vuetify 3 (Vite)
- [VexFlow](https://www.vexflow.com/) pour le rendu des portées
- Tone.js (lecture), @tonejs/midi (export), chargés seulement dans l'éditeur
- TanStack Query (`@tanstack/vue-query`) pour les partitions — aujourd'hui sur localStorage, demain sur le backend Go

## Développement

```bash
npm install
npm run dev        # http://localhost:5173/ (exposé sur le réseau local pour tester sur mobile)
npm test           # vitest
npm run build      # typecheck + build dans dist/
```

Clavier sur desktop : `C D E F G A B` ou `1`–`7`.

Éditeur au clavier : `C`–`B` / `1`–`7` posent un point après la sélection, durées `W` ronde · `H` blanche · `Q` noire · `I` croche · `S` double, `.` point, `R` silence, `+`/`-`/`N` dièse/bémol/bécarre, `↑`/`↓` hauteur (`⇧` octave), `←`/`→` élément précédent/suivant, `Alt ↑/↓` voix, `⌫` supprimer, `Échap` désélectionner, `Ctrl Z` / `Ctrl ⇧ Z`, `Espace` écouter.

## Organisation

```
src/music/model        modèle de partition (Score/Staff/Voice/Note) et calculs de durées/mesures
src/music/render       rendu VexFlow : StaffView (statique), ScrollingStaff (jeu), PageView (éditeur)
src/music/audio        lecteur Tone.js
src/music/midi         export MIDI
src/features/reading   jeu de lecture : niveaux, générateur, état de partie, écrans
src/features/editor    éditeur : logique de saisie, modèles, stockage (scoresApi + vue-query), écrans
```

Design : [lecture](docs/superpowers/specs/2026-11-19-lecture-notes-mvp-design.md) · [accords](docs/superpowers/specs/2026-12-09-lecture-accords-design.md) · [écriture](docs/superpowers/specs/2026-11-19-editeur-partition-design.md) · [écriture v2](docs/superpowers/specs/2026-11-20-editeur-points-design.md)

## Déploiement

- **Production : Cloudflare Workers** (Worker `sheet-music` avec assets statiques), à la racine du domaine (`base: '/'`). La config est dans `wrangler.jsonc` (sert `dist`, toute URL inconnue renvoie l'app). Le fichier `public/_headers` règle le cache (assets immuables, `index.html` toujours revalidé). Adresse technique : https://sheet-music.paul-doazan.workers.dev
- **Transitoire : GitHub Pages**, sous `/sheet-music/` (`.github/workflows/pages.yml`, qui build avec `VITE_BASE=/sheet-music/`), le temps de migrer les données.
- Autre base : `VITE_BASE=/mon-chemin/ npm run build`.

### Mise en place sur Cloudflare

1. Acheter le domaine (Cloudflare Registrar), appelé ici `<ton-domaine>`.
2. Dashboard Cloudflare → **Workers & Pages** → **Create** → **Import a repository** → autoriser GitHub et choisir `PaulDoazan/sheet-music` (nom du Worker : `sheet-music`, comme dans `wrangler.jsonc`).
3. Worker → **Settings** → **Build** : branche `main`, **Build command** `npm test && npm run build`, **Deploy command** `npx wrangler deploy`, variable de build `NODE_VERSION=22` (le fichier `.nvmrc` la fournit aussi).
4. Chaque push sur `main` déclenche build + tests + déploiement.
5. Worker → **Settings** → **Domains & Routes** → **Add** → **Custom domain** : ajouter `<ton-domaine>` puis `www.<ton-domaine>`.
6. Rediriger `www` vers le domaine nu : **Rules** → **Redirect Rules** → règle « si le nom d'hôte est `www.<ton-domaine>`, rediriger vers `https://<ton-domaine>/`, code 301 » (l'enregistrement DNS `www` doit rester proxifié, nuage orange).
7. **Migrer les données** (le stockage est local à chaque origine) : sur `pauldoazan.github.io/sheet-music`, ⚙ sur l'accueil → **Exporter** ; sur `https://<ton-domaine>/`, ⚙ → **Importer**.
8. Plus tard, une fois les données migrées : remplacer le site GitHub Pages par une redirection vers le nouveau domaine.

### Formulaire de contact

Le bouton **Contact** de l'accueil envoie le message au Worker (`worker/`, route `/api/contact`), qui le fait suivre par e-mail via Cloudflare Email Routing. L'adresse de destination n'est jamais dans le code ni dans le site : c'est un secret du Worker. Anti-spam : Cloudflare Turnstile. Le formulaire ne fonctionne que sur le domaine Cloudflare (pas sur GitHub Pages).

Mise en place, une fois :

1. Zone `solfabox.app` → **Email** → **Email Routing** → **Enable** (ajoute les enregistrements MX/SPF), puis **Destination addresses** → ajouter l'adresse qui recevra les messages et cliquer le lien de confirmation reçu.
2. **Turnstile** → **Add widget** : domaine `solfabox.app` (et `sheet-music.paul-doazan.workers.dev` si besoin), mode **Managed**. Noter la *site key* et la *secret key*.
3. Définir les secrets du Worker (dashboard → Worker → **Settings** → **Variables and Secrets**, type *Secret*, ou `npx wrangler secret put <NOM>`) : `CONTACT_TO` (adresse de destination), `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`.
4. L'expéditeur est `contact@solfabox.app` (`vars.CONTACT_FROM` dans `wrangler.jsonc`). Tant que les secrets manquent, le formulaire répond « pas encore configuré ».

En local : créer `.dev.vars` (ignoré par git) avec les clés de test Turnstile, puis `npm run build && npx wrangler dev` ; les mails envoyés sont écrits dans `.wrangler/tmp/email/`.

```
CONTACT_TO=dest@example.com
TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET=1x0000000000000000000000000000000AA
```

## Crédits

Son de piano : échantillons [Salamander Grand Piano](https://archive.org/details/SalamanderGrandPianoV3) d'Alexander Holm, sous licence [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) (version MP3 diffusée par Tone.js), dans `public/audio/piano/`.
