# Migration Supabase – Préparation détaillée

Ce document synthétise `schema-code-strategy.md`, `000_base_schema.sql` et `complete_migration.md` pour aboutir à un plan d'action concret avant d'exécuter la migration. Les étapes sont classées dans l'ordre de réalisation et incluent les informations dont j'aurai besoin de ta part.

## 1. Pré-requis & environnement
- [ ] **Secrets vérifiés** – Confirmer que `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SHOPIFY_API_*` sont présents dans `.env.mcp` / `.env.shopify`. ➜ Besoin de toi seulement si un secret manque ou doit être régénéré.
- [ ] **Staging Supabase** – Créer/valider un projet de test. J'utilise cet espace pour appliquer `Supabase 2/000_base_schema.sql`, jouer les scripts et Edge Functions.
- [ ] **Inventaire du legacy** – Exporter la liste des tables/colonnes actuelles pour que je puisse écrire les scripts de transformation (un simple `pg_dump --schema-only` suffit).
- **Connexion CLI Supabase (nouvelle procédure)** :
  1. Installer ou mettre à jour la CLI (`npm install -g supabase`).
  2. `supabase login --token <PAT>` pour stocker le token dans `~/.supabase/access-token` (le binaire ouvre le navigateur, sinon passer `--token`).
  3. Se placer à la racine du repo puis exécuter `supabase link --project-ref jhsdlbgzqcwobszsfkdi --password 'SabayaYoussef@Charifa6723'`. La CLI lie le dossier courant au projet distant, vérifie la config PostgREST et sauvegarde le mot de passe (ou tu peux exporter `SUPABASE_DB_PASSWORD` pour éviter l'invite).
  4. Une fois lié, les commandes `supabase db push` / `db pull` / `db dump` ciblent directement ce projet ; on pourra pousser `supabase/bootstrap.sql` en utilisant `supabase db push` (ou `supabase db push --file Supabase\ 2/000_base_schema.sql` si on passe par un fichier unique).

## 2. Sauvegardes & exports
- [ ] **Dump des tables critiques** – `admin_roles`, `contacts`, `packs`, `products`, `team_members`, `wallpapers` + tables historiques (`inventory_stock`, `inventory_arrivals`, `inventory_transfers`, `consignment_allocations`, `sales*`, `cash_movements`, `shopify_shipments`). Commande proposée : `supabase db dump --schema public --data-only --table ...`.
- [ ] **Stockage sécurisé** – Poser ces exports dans `supabase/backups/<date>` pour traçabilité.

## 3. Implémentation du schéma cible
- [ ] **Appliquer `000_base_schema.sql`** dans l'environnement staging (fichier complet, déjà prêt).
- [ ] **Compléter les triggers** – Ajouter `set_audit_fields()` + `log_stock_movement` dans `supabase/bootstrap.sql` afin que Vite/Supabase CLI puissent tout provisionner automatiquement.
- [ ] **Policies RLS** – Générer les policies basées sur `role_permissions_cache` pour chaque table critique (`contacts`, `products`, `stock_levels`, etc.).

## 4. Scripts de migration de données
Pour chaque point je préparerai un script Node (dans `scripts/supabase-migrations/`) ou SQL. Il me faudra :
- Accès lecture à l'ancienne base (connection string) ✅
- Mapping exact des colonnes lorsqu'il y a ambiguïté (demandé ci-dessous si nécessaire)

| Domaine | Source legacy | Nouvelle table | Notes |
| --- | --- | --- | --- |
| Contacts | `contacts` | `contacts`, `contact_payment_terms`, `contact_balances` | Utiliser `solde_initial` ➜ `contact_balances` et créer `contact_types` manquants. |
| Catalogues | `products`, `packs` | `products`, `product_suppliers`, `product_aliases`, `packs`, `pack_items` | Création de `product_categories`/`suppliers` s'ils n'existent pas. |
| Stock | `inventory_arrivals`, `inventory_transfers`, `stock_movements` legacy | `inbound_shipments`, `inbound_lines`, `stock_movements`, `stock_movement_lines`, `stock_levels` | Script de recalcul `stock_levels` (SUM mouvements). |
| Consignation | `consignment_allocations` | `consignment_buffers`, `consignment_loans`, `consignment_inventories` | Initialiser `quantity_total` = `assigned_quantity`. |
| POS/Ventes | `sales*`, `cash_movements` | `pos_sessions`, `pos_carts`, `pos_cart_items`, `pos_payments`, `cash_movements` | Construction de sessions synthétiques par jour/dépôt + appel `log_stock_movement`. |
| Shopify | `shopify_shipments`, JSON `sales` | `shopify_orders`, `shopify_order_lines`, `shopify_shipments`, `shopify_sync_logs`, `shopify_sync_states` | Mapper `sku` via `product_aliases`. |

Je prioriserai l'écriture de scripts dans l'ordre ci-dessus pour pouvoir tester incrementalement.

## 5. Backend (Edge Functions / RPC)
Créer les Edge Functions décrites dans `schema-code-strategy.md` :
- Contacts : `contacts-upsert` (gestion `contact_payment_terms`, `contact_balances`).
- Catalogue : `packs-save`, `product-media`.
- Stock : `inventory-receive`, `inventory-transfer`, `consignment-loan`, `consignment-inventory-close`, fonction partagée `log_stock_movement`.
- POS : `pos-checkout`, `pos-session-open`, `pos-session-close`, `cash-movements`.
- Shopify : `shopify-sync-*` (Casablanca, Tétouan) avec logs.
- Achats : `expenses-save`, `expenses-approval`.
- Facturation : `invoices-issue`, `invoices-pay`.
- Admin : `assign-role`, `wallpaper-manager`.

Chaque fonction sera accompagnée d'un test Node (`tests/supabase/<fonction>.test.ts`) basé sur `supabase-js` pour vérifier les triggers `log_stock_movement`/audit.

## 6. Front & client Supabase
- [ ] Mettre à jour le client Supabase (`src/shared/supabaseClient.ts`) pour pointer vers les nouvelles RPC.
- [ ] Refactorer chaque feature (`src/features/*`) pour consommer les nouvelles tables/APIs :
  - Contacts, Catalogue, Inventaire, POS, Consignation, Achats, Factures, Settings.
- [ ] Ajouter écrans Budgets/Facturation si manquants.

## 7. Validation & QA
- [ ] Tests automatiques (`npm run typecheck`, `npm run build`, tests supabase-js).
- [ ] QA manuelle sur staging : cas POS, consigne, Shopify, Achats, Factures.

## 8. Cutover & post-migration
- [ ] Fenêtre de maintenance, snapshot final.
- [ ] Application du schéma en prod + exécution scripts.
- [ ] Déploiement Edge Functions + front.
- [ ] Monitoring (Shopify sync, POS) 48h.
- [ ] Suppression progressive des tables legacy et mise à jour documentation (AGENTS.md, README, docs internes).

## Points nécessitant ton aide
1. Confirmation/accès aux secrets ➜ pour tester l'appliquer du schéma dans une instance staging.
2. URL/credential de la base legacy ➜ indispensable pour écrire les scripts d'import.
3. Validation business de certains mappings :
   - Catégories produits : faut-il recréer la hiérarchie telle quelle ou la normaliser ?
   - Règles spécifiques pour `consignment_payments` (p. ex. gestion des écarts) ?

Une fois ces éléments fournis, je pourrai commencer :
1. Provisionner la base staging avec `000_base_schema.sql`.
2. Générer les templates de scripts (Node) pour chaque migration.
3. Implémenter les triggers/policies et les Edge Functions prioritaires (`log_stock_movement`, POS, inventory`).

Tu peux me donner les infos demandées directement par message, je m'occupe du reste.
