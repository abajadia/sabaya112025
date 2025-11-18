# Plan intégral avant suppression du legacy

Objectif : basculer de la base actuelle vers `000_base_schema.sql` tout en conservant les données critiques (`admin_roles`, `contacts`, `packs`, `products`, `team_members`, `wallpapers`). Ce plan décrit chaque étape à implémenter (SQL, scripts, code) avant d’éteindre l’ancien schéma.

## 0. Pré-requis
- **Secrets** : vérifier que `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SHOPIFY_API_*` sont stockés dans `.env.mcp`/`.env.shopify`. Les nouveaux services utiliseront ces clés pour migrations et Edge Functions.
- **Environnements** : créer un environnement de staging Supabase distinct pour tester migrations et Edge Functions.

## 1. Sauvegarde & export
1. Exporter en CSV/SQL les tables conservées (`admin_roles`, `contacts`, `packs`, `products`, `team_members`, `wallpapers`). Utiliser `supabase db dump` ou `pg_dump`.
2. Exporter aussi les tables critiques même si non conservées, pour rollback (`inventory_stock`, `consignment_allocations`, `sales`, `cash_movements`, `shopify_shipments`).

## 2. Implémenter le schéma cible
1. Appliquer `Supabase 2/000_base_schema.sql` dans un environnement vierge (staging). Inclus extensions, nouvelles tables, colonnes audit, triggers `log_stock_movement`.
2. Compléter `000_base_schema.sql` avec les triggers `set_audit_fields()` et policies RLS (template à écrire maintenant) pour toutes les tables.
3. Ajouter `FUNCTION`/`TRIGGER` pour décrémentation auto `stock_levels` lors des insertions dans `stock_movement_lines` si désiré.

## 3. Scripts de migration de données
Écrire scripts (Node ou SQL) pour transférer les données legacy vers la nouvelle structure.
### 3.1 Tables à conserver (copie directe)
- `admin_roles`, `team_members`, `contacts`, `products`, `packs`, `wallpapers` : script qui insère directement dans les nouvelles tables correspondantes (`products` déjà structurés mais ajouter `sku`, `category_id`, `supplier_id`).
  - Mapping : `products.category` → nouvelle table `product_categories` (création si inconnue).
  - `products.supplier` (texte) → créer contact type fournisseur si inexistant, remplir `product_suppliers`.
  - `packs` legacy : migrer vers `packs` + `pack_items` (extraction via `pack.items` JSON si dispo, sinon extraire du front).

### 3.2 Stock & inventaire
- Transformer `inventory_arrivals` → `inbound_shipments` + `inbound_lines`.
- Transformer `inventory_transfers` + `stock_movements` legacy → `stock_movements` nouvelle structure (utiliser `source_table` = `inventory_transfers`).
- Recalculer `stock_levels` initial via script (`select sum(...) group by product_id, depot_id`).
- Migrer `consignment_allocations` → `consignment_buffers` + `consignment_loans` (init `quantity_total = assigned_quantity`).

### 3.3 POS & ventes
- Extraire `sales` legacy (`sales_* partitions`).
  - Créer `pos_sessions` synthétiques (une par journée/dépôt) pour référencer les ventes passées.
  - Pour chaque `sale`, créer `pos_carts` (id = sale.id), `pos_cart_items` depuis `line_items`, `pos_payments` (payment_method + total). Définir `cash_register_id`/`currency`.
  - Invoquer `log_stock_movement` lors de la migration pour réduire `stock_levels` (sinon recalcul complet).
- Migrer `cash_movements` legacy vers nouvelle table (en liant à la session correspondante si possible).

### 3.4 Consignation & déclarations
- `consignment_allocations` → tampon `consignment_buffers` (source_depot, partner_depot). Si historique d’inventaire, créer `consignment_inventories` + `consignment_inventory_lines` pour les déclarations passées.
- `sales` consignation : marquer `pos_carts` correspondants et `consignment_payments` (mode `cash/card/transfer`).

### 3.5 Shopify
- Migrer `shopify_shipments`, `shopify_sync_logs` vers tables dédiées. Créer `shopify_orders` & `shopify_order_lines` depuis `sales` Shopify si nécessaire (utiliser `line_items`).

## 4. Implémentation backend
1. Créer Edge Functions / RPC :
   - `contacts-upsert`
   - `packs-save`
   - `inventory-receive` / `inventory-transfer`
   - `pos-checkout`
   - `pos-session-open/close`
   - `consignment-loan`, `consignment-inventory-close`
   - `shopify-sync-casa/tetouan` nouvelle version (écrit dans tables normalisées)
   - `expenses-save` / `expenses-approval`
   - `invoices-issue` / `invoices-pay`
   - `assign-role`
2. Ajouter tests (Node + supabase-js) pour chaque RPC (notamment vérification `log_stock_movement`).

## 5. Implémentation front
1. Mettre à jour `supabase` client pour utiliser RPCs (au lieu de `.from('products')` direct), ou ajuster requêtes vers nouvelles tables (`stock_levels`).
2. Refactoriser chaque fenêtre (Contacts, Catalogue, Inventaire, POS, Consignation, Achats, Factures, Settings) pour consommer les APIs.
3. Ajouter nouveaux écrans (Budgets, Facturation) si besoin.

## 6. Validation
1. Vérifier via staging :
   - Stock baisse bien après vente/test.
   - Consignation tampon + inventaire fonctionnent.
   - Rapports Achats/Shopify/coffres affichent les bonnes données.
2. Exécuter tests automatisés + QA manuelle.

## 7. Cutover (production)
1. Suspendre l’écriture sur l’ancienne base (mettre app en maintenance).
2. Snapshot final des tables conservées.
3. Appliquer `000_base_schema.sql` en production.
4. Lancer scripts de migration (dans l’ordre défini plus haut).
5. Déployer Edge Functions et front refactorisé, basculer secrets (Shopify/Supabase). Vérifier que `SUPABASE_URL` & `KEY` pointent vers la nouvelle base.
6. Monitorer logs (Shopify sync, POS) pour s’assurer qu’il n’y a pas de `stock_movements` manquants.

## 8. Nettoyage
- Supprimer (après validation) les tables obsolètes : `inventory_stock`, `inventory_arrivals`, `inventory_transfers`, `consignment_allocations`, `sales_*`, `cash_movements` legacy, `shopify_shipments` (ancienne version) etc.
- Mettre à jour la documentation (AGENTS.md, README) pour refléter la nouvelle structure.

Tant que toutes ces étapes ne sont pas complétées/testées, conserver l’ancienne base et le code legacy. EOF
