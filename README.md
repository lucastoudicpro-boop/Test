# 📦 Gestion de Stock

Application web complète de gestion de stock, en français, **sans aucune dépendance
externe** : Node.js et son module SQLite intégré suffisent.

## Fonctionnalités

- **Tableau de bord** — indicateurs clés (nombre de produits, valeur du stock en prix
  d'achat et de vente, alertes, ruptures), graphique des entrées/sorties sur
  30 jours, produits en alerte, derniers mouvements, plus fortes valeurs de stock.
- **Produits** — création, modification, suppression ; recherche plein texte,
  filtres (catégorie, fournisseur, état du stock), tri sur toutes les colonnes,
  pagination ; référence SKU unique (générée automatiquement si absente) ;
  prix d'achat et de vente, emplacement, seuil d'alerte par produit ;
  boutons d'entrée/sortie rapides sur chaque ligne.
- **Mouvements de stock** — entrées, sorties et ajustements d'inventaire avec motif
  et note ; le stock ne se modifie **que** par mouvement (traçabilité complète) ;
  une sortie supérieure au stock disponible est refusée par le serveur ;
  historique filtrable (produit, type, période, recherche) et paginé, avec la
  colonne « stock après » à chaque mouvement.
- **Alertes** — statuts « Stock bas » (sous le seuil) et « Rupture » (stock à zéro),
  badge de comptage dans la navigation, filtre dédié.
- **Catégories & Fournisseurs** — gestion complète, nombre de produits liés,
  coordonnées des fournisseurs ; la suppression d'une catégorie ou d'un
  fournisseur ne supprime pas les produits (ils passent en « sans catégorie /
  sans fournisseur »).
- **Import / Export CSV** — exports produits et mouvements (UTF-8, séparateur « ; »,
  compatibles Excel français) ; import de produits avec modèle téléchargeable,
  création/mise à jour par SKU, création automatique des catégories et
  fournisseurs, rapport d'erreurs ligne par ligne.

## Démarrage

Prérequis : **Node.js ≥ 22.5** (le module `node:sqlite` est intégré).

```bash
# Lancer l'application
npm start
# puis ouvrir http://127.0.0.1:3000

# (Facultatif) Charger des données de démonstration
npm run seed            # refuse si des produits existent déjà
npm run seed -- --force # remplace tout

# Lancer les tests (36 tests d'API)
npm test
```

Variables d'environnement :

| Variable  | Défaut          | Rôle                                  |
|-----------|-----------------|---------------------------------------|
| `PORT`    | `3000`          | Port d'écoute                         |
| `HOST`    | `127.0.0.1`     | Interface d'écoute (`0.0.0.0` pour exposer sur le réseau) |
| `DB_PATH` | `data/stock.db` | Emplacement de la base SQLite         |

## Sauvegarde

Toutes les données vivent dans **`data/stock.db`** : copiez ce fichier
(application arrêtée) pour une sauvegarde complète, ou utilisez les exports CSV
depuis la page « Import / Export ».

## Architecture

```
server.js              Point d'entrée (écoute HTTP)
src/
  app.js               Assemblage : routeur API + fichiers statiques
  db.js                Schéma SQLite, transactions
  router.js            Mini-routeur HTTP (motifs /api/…/:id)
  http.js              Réponses JSON/CSV, lecture des corps, erreurs HTTP
  validate.js          Validation des entrées (messages en français)
  csv.js               Génération et analyse CSV (guillemets, ; ou ,)
  routes/              produits, catégories, fournisseurs, mouvements,
                       tableau de bord, import/export
  seed.js              Données de démonstration
public/                Interface web (SPA, ES modules, aucune bibliothèque)
test/api.test.js       Tests de l'API (node:test)
```

### Choix de conception

- **Zéro dépendance** : rien à installer (`npm install` inutile), pas de
  compilation native, démarrage immédiat.
- **Stock uniquement par mouvements** : la modification d'un produit ne touche
  jamais la quantité ; chaque variation est tracée (type, motif, note, stock
  résultant), l'historique est immuable.
- **Intégrité en base** : clés étrangères actives, contraintes `CHECK`
  (quantités et prix jamais négatifs), transactions pour toute écriture
  composée, unicité des SKU insensible à la casse.
- **Application locale mono-utilisateur** : pas d'authentification intégrée ;
  n'exposez pas le port sur un réseau non fiable sans le protéger
  (pare-feu, VPN ou reverse proxy avec authentification).

## API REST

Toutes les réponses (et messages d'erreur) sont en JSON, en français.
Les corps de requête exigent l'en-tête `Content-Type: application/json`
(`text/csv` pour l'import) — cela sert aussi de protection anti-CSRF.

| Méthode & route | Rôle |
|---|---|
| `GET /api/dashboard` | Agrégats du tableau de bord |
| `GET /api/products` | Liste (`q`, `category_id`, `supplier_id`, `stock=ok/low/out/alert`, `sort`, `dir`, `page`, `per_page`) |
| `POST /api/products` | Création (stock initial ⇒ mouvement « Stock initial ») |
| `GET/PUT/DELETE /api/products/:id` | Détail (+ derniers mouvements), modification, suppression |
| `GET /api/movements` | Historique (`product_id`, `type`, `q`, `from`, `to`, pagination) |
| `POST /api/movements` | `{product_id, type: IN/OUT/ADJUST, quantity, reason?, note?}` |
| `GET/POST /api/categories`, `PUT/DELETE /api/categories/:id` | Catégories |
| `GET/POST /api/suppliers`, `PUT/DELETE /api/suppliers/:id` | Fournisseurs |
| `GET /api/export/products.csv`, `GET /api/export/movements.csv` | Exports |
| `GET /api/import/template.csv`, `POST /api/import/products` | Import (corps `text/csv`) |
