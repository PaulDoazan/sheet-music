# Lecture : rythme

## Besoin

Dans Lecture, deux catégories : **Mélodie** (le jeu existant, inchangé) et **Rythme**. En Rythme, on lit quelques mesures et on les joue sur un bouton **Do**, au tempo qu'on veut : on garde le bouton enfoncé le temps de chaque note et on le relâche pendant les silences. Juste ou pas, l'appli joue ensuite le bon rythme, puis passe à de nouvelles mesures. Option : jouer sur les sept notes (clé de Sol ou de Fa), il faut alors aussi la bonne note.

Pourquoi tenir plutôt que taper : sans tempo imposé, taper ne donne que les attaques. « Noire + soupir » et « blanche » ont alors les mêmes attaques, et la durée de la dernière note ne se mesure pas.

## Écrans et routes

| Route | Écran |
|---|---|
| `/read` | choix Mélodie / Rythme (un ancien lien `/read?…` avec réglages part vers `/read/melody`) |
| `/read/melody` | menu Mélodie (ex-`/read`) |
| `/read/rhythm` | menu Rythme |
| `/play/rhythm` | partie de rythme |

## Réglages (`RhythmSettings`, `sheet-music:rhythm-settings`, inclus dans l'export de données)

| Champ | Valeurs | Défaut | URL |
|---|---|---|---|
| `values` | ronde, blanche pointée, blanche, noire pointée, noire, croche, double croche ; pause, demi-pause, soupir, demi-soupir | blanche, noire, croche, soupir | `v=h,q,8,qr` |
| `measures` | 1 à 4 | 2 | `m` |
| `beats` | 2/4, 3/4, 4/4 | 4/4 | `ts` |
| `pitches` | `do` (Do seul), `treble`, `bass` | `do` | `p` |
| `tolerance` | souple, normale, stricte | normale | `tol` |

Le menu signale des valeurs qui ne remplissent pas une mesure (ex. ronde seule en 3/4) et bloque « Jouer ». Un aperçu d'une mesure suit les réglages.

## Génération (`rhythm/generator.ts`)

- Écriture simple, sans syncope : une valeur plus courte qu'un temps reste dans son temps, calée sur sa durée ; les autres commencent sur un temps ; la blanche ne chevauche pas le milieu d'une mesure à 4 temps ; ronde et pause seulement en 4/4, mesure entière.
- Jamais de silence en tout premier (pas mesurable sans tempo), jamais deux silences d'affilée. Les silences pèsent moitié moins que les notes au tirage.
- Recherche exacte avec mémo (`can(position, silence précédent)`) : on ne tire que des valeurs qui laissent une fin possible.
- Mode Do seul : toutes les notes sur Do5 (3e interligne en clé de Sol, sans ligne supplémentaire). Mode notes : marche du générateur Mélodie (tessiture par défaut de la clé, sauts ≤ tierce).

## Évaluation (`rhythm/evaluate.ts`)

- Tempo de l'élève `k` (ms par temps) : moindres carrés passant par l'origine sur les attaques (attaque i − attaque 0 contre début écrit i − début écrit 0). Une seule note : tenue / durée écrite.
- Chaque note est jugée sur **sa place** : le temps jusqu'à l'attaque suivante, rapporté à `k × (valeur + silence qui suit)`, doit rester dans `[1/(1+t), 1+t]`, sinon « trop court » / « trop long ».
- Et sur **sa tenue** (part de cet intervalle où le bouton est enfoncé) : relâché avant la moitié du silence qui suit, sinon « silence » ; tenu au moins `1 − 1,4t` de sa valeur pour une noire ou plus (0,2 pour croche et double croche, qui peuvent être piquées), sinon « à tenir ».
- Dernière note : seule sa tenue compte (trop courte, ou trop longue alors qu'un silence suit).
- `t` : souple 0,4, normale 0,28, stricte 0,18. Mode notes : mauvaise note → nom de la note attendue.
- Essai clos à la dernière note relâchée, ou sans appui bien après l'attaque attendue de la note suivante (au tempo estimé, au moins 1,5 s) : les notes restantes sont « pas jouées ».

## Partie

- Le premier appui lance l'essai. Le bouton sonne tant qu'il est tenu (extinction courte, pour entendre les silences). Clavier : espace (ou C) en Do seul ; C…B ou 1…7 en mode notes.
- Verdict : notes en vert / rouge, étiquette de la faute sous la note, nombre de notes pas jouées.
- Relecture au tempo de l'élève (borné à 40–160, 72 sans estimation) : une mesure de décompte au métronome, puis le rythme au piano avec le métronome sur chaque temps ; un curseur suit la note jouée. Puis exercice suivant ; « Suivant » passe la relecture.
- Compteur : réussis / joués, série en cours. Pas de record.
- Portée (`RhythmStaff.vue`) : clé, chiffrage, barres, ligatures par temps, points ; nombre de lignes choisi pour la plus grande échelle lisible (une ligne en paysage, jusqu'à une mesure par ligne en portrait).

## Hors périmètre (pour plus tard)

- Tessiture réglable en mode notes (défaut fixe : Mi4–Fa5 en Sol, Sol2–La3 en Fa).
- Syncopes, liaisons, triolets, mesures composées (6/8).
