# Lecture : mode accord

## Besoin

Lire des notes empilées (accords) en plus des notes isolées : on nomme les notes de l'accord de la plus grave à la plus aiguë ; une note ratée compte −1 et on passe à celle du dessus. Un accord peut être sur une portée ou à cheval sur les deux (mode Sol + Fa).

## Réglages (`ReadingSettings.chords`)

| Champ | Valeurs | Défaut |
|---|---|---|
| `mode` | `off` (notes seules), `mixed` (accords + notes, ~1 colonne sur 3), `only` (accords seuls) | `off` |
| `minNotes` / `maxNotes` | 2 à 10, min ≤ max (curseur à deux poignées) | 3 / 3 |
| `maxGap` | écart max entre deux notes **voisines** de l'accord, en degrés (2de … octave, libre) | 3 (quarte) |
| `coherent` | `true` : accord parfait (do, ré, mi, fa, sol, la) ou de septième (tous les degrés, dès 4 notes) de do majeur ; `false` : notes quelconques, dissonances comprises | `true` |

- Notes naturelles seulement, comme le reste du jeu (les boutons ne nomment que Do…Si).
- Accord cohérent : quand il a au moins autant de notes que l'accord de référence, toutes ses notes y sont (pas de « do-sol-do » pour 3 notes).
- Saut max : ne concerne que les notes isolées (masqué en « accords seuls »). Après un accord, la marche repart de sa note la plus grave.
- URL : `ch=off|mixed|only`, puis si actif `cn=3-5`, `cg=3|free`, `cc=1|0`. Stockage : `maxGap` libre écrit `'free'`.
- Records : la clé ne change pas sans accords (anciens records valables) ; sinon suffixe `|mode:min-max:gap:c|d`.

## Génération (`generator.ts`)

- Zone : la portée jouée ; en Sol + Fa, 40 % à cheval (au moins une note sur chaque portée), 30 % sur chaque portée. Une note présente dans les deux tessitures s'écrit en Sol à partir du do central.
- Recherche exacte avec mémo : `can(position, notes restantes, classes couvertes, portées couvertes)` ; on tire une note de départ puis chaque note suivante parmi celles qui laissent une fin possible.
- Réglages trop serrés : autres zones et accords, puis moins de notes ; sans accord possible, note isolée. La modale affiche le maximum atteignable (`maxChordSize`).

## Affichage

- Une colonne du ruban = une note ou un accord (une `StaveNote` par portée, même abscisse).
- Note attendue : couleur primaire **et** flèche à sa droite (primaire et erreur sont trop proches pour la couleur seule). Noms des notes ratées à gauche des têtes.
- Accord trouvé sans faute : il sonne en entier.

## Modale « Notes travaillées »

- Tessitures : une colonne par clé, la plus aiguë au-dessus de la plus grave (portrait étroit : clé par clé).
- En-tête et « Valider » fixes, le corps défile quand il dépasse l'écran (petits écrans, paysage mobile).
