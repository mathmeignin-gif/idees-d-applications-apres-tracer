# Séance

Le carnet de séance du coach : reps et charges de chaque client, séances types à réutiliser, dernière perf sous les yeux, alerte sur les exercices à éviter, minuteur de repos et résumé prêt à envoyer. Fonctionne sans réseau.

## Installer sur iPhone

1. Ouvre l'adresse de l'appli dans Safari.
2. Touche **Partager**, puis **Sur l'écran d'accueil**.
3. Ouvre Séance depuis son icône, puis ajoute un client ou importe un fichier.

Les clients et les séances restent sur le téléphone. **Ne mets jamais une sauvegarde dans ce dépôt : il est public.**
Pense à sauvegarder régulièrement depuis **Réglages**.

## Développer

```sh
npm start            # http://localhost:8080
npm test             # règles de l'appli, version du cache
node tests/e2e.mjs         # une séance complète (demande Playwright)
node tests/e2e-types.mjs   # les séances types (demande Playwright)
npm run stamp        # à lancer après chaque modification, pour que les téléphones se mettent à jour
```

Aucune dépendance à installer et aucune étape de compilation : les fichiers sont servis tels quels.

| Fichier | Rôle |
|---|---|
| `js/core.js` | Dernière perf, progrès, résumé, recherche, sauvegarde |
| `js/library.js` | Exercices de départ et leurs abréviations |
| `js/store.js` | Enregistrement sur le téléphone |
| `js/app.js` | Écrans et actions |
| `sw.js` | Fonctionnement sans réseau |

## Crédits

Icônes [Pictogrammers](https://pictogrammers.com) (Apache 2.0). Polices Anton et Montserrat (SIL OFL).
