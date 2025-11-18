# Supabase data migration scripts

Ces scripts orchestrent la bascule des données legacy vers le nouveau schéma (`Supabase 2/000_base_schema.sql`).

## Pré-requis
- `LEGACY_DATABASE_URL` doit pointer vers la base actuelle (lecture seule).
- `SUPABASE_DB_URL` doit pointer vers la base de staging/production cible **vide**.
- `npm install` (ajoute le client `pg`).

## Commandes
- Aperçu sans écriture :
  ```bash
  node scripts/supabase-migrations/run-all.mjs --dry-run --only=contacts,catalog
  ```
- Exécution complète (une fois la base cible prête) :
  ```bash
  SUPABASE_DB_URL=postgresql://... node scripts/supabase-migrations/run-all.mjs
  ```

Chaque module (contacts, catalog, inventory, consignment, pos, shopify, expenses, invoices, admin) logue les étapes à réaliser et sera complété avec les INSERT/UPSERT progressifs.
