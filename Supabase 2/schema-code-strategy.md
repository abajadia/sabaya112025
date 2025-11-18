# Stratégie de mise en œuvre côté code (Supabase)

Ce document décrit comment j’écrirais le code (Edge Functions, scripts Node, policies) pour exploiter chaque table définie dans `000_base_schema.sql`. Objectif : garantir une cohérence transactionnelle, audit trail et synchronisation entre modules sans produire encore le code concret.

## 1. Contacts & Organisations
- **API/Edge Function** `contacts-upsert` : payload validé (zod/valibot) qui insère/MAJ `contacts`, `contact_payment_terms`, `contact_balances` au sein d’une transaction. Récupère `request.ip` pour `created_ip`/`updated_ip`.
- **Hooks front** : utiliser Supabase JS `insert/update` via RPC pour bénéficier des triggers d’audit.
- **Policies** : RLS basée sur `role_permissions_cache` (ex : permission `contacts:write`).

## 2. Warehouses & Product Catalog
- **Sync script (Node)** : importe produits Shopify → upsert `products` (clé `sku`), alimente `product_aliases`, `product_images`, `product_suppliers`. Toute modification de prix enregistre une ligne `product_prices_history`.
- **Service `packs-save`** : calcule `pack_price_normal` côté serveur, enregistre `pack_items`. Service `product-media` gère l’upload/crop via `file_assets`.
- **Triggers** : recalcul des alertes et insertion auto dans `product_prices_history` quand `price_ttc` change.

## 3. Stock & Inventaire
- **Service `inventory-receive`** : consomme `inbound_shipments`, valide statuts, écrit `stock_movements` (avec `source_table/source_id`) et met à jour `stock_levels` via transaction `FOR UPDATE`.
- **Migration legacy** : scripts `inventory-arrivals-migrate` et `inventory-transfers-migrate` lisent les tables historiques et alimentent `inbound_shipments` + `stock_movements`. Script `consignment-buffer-seed` initialise `consignment_buffers`/`consignment_loans` depuis `consignment_allocations`.
- **Consignation** :
  - Edge Function `consignment-loan` incrémente/décrémente `consignment_buffers` (avec `source_depot`/`partner_depot`) puis, lors du transfert effectif, appelle `log_stock_movement`.
  - `consignment-inventory-close` crée `consignment_inventories`, `consignment_inventory_lines`, décrémente `stock_levels` selon `vendu` via `log_stock_movement` et génère `consignment_payments` (caisse consignation).

## 4. POS classique (Sabaya/Charifa)
- **Edge Function `pos-checkout`** :
  - verrouille `stock_levels` via `SELECT ... FOR UPDATE` et vérifie la disponibilité,
  - crée `pos_carts`, `pos_cart_items`, `pos_payments` puis appelle `log_stock_movement` pour chaque ligne (`movement_type='mouvement'`/`'sale'`, `source_table='pos_carts'`, `source_id=cart_id`),
  - décrémente `stock_levels` dans la même transaction (corrige le bug legacy),
  - met à jour `pos_sessions` (`expected_balance`, `discrepancy`, `total_sales_count`) et journalise `created_by` + IP.
  - **Tests** : couvrir systématiquement la création de `stock_movements`.
- **Session management** : Edge Functions `pos-session-open/close` créent/ferment `pos_sessions` (statut `open/closed`, `closing_notes`).
- **Cash movements** : service `cash-movements` écrit dans `cash_movements` (dépôt/retrait/ajustement) et rattache l’entrée à la session + caisse. Migration legacy = ingestion des anciennes lignes `cash_movements`.

## 5. Shopify Connectors
- Les Edge Functions `shopify-sync-*` upsert `shopify_orders`, `shopify_order_lines`, `shopify_shipments` et loguent dans `shopify_sync_logs`. En sortie :
  - Upsert idempotent (`shopify_order_id` + `warehouse_id`).
  - Résolution des produits via alias/SKU, sinon stockage dans `raw_payload` + `shopify_sync_logs` (`unmatchedLines`).
  - Mise à jour `shopify_sync_states.last_synced_at`.
  - Appel de `log_stock_movement` pour décrémenter `stock_levels` du dépôt Shopify.

## 6. Achats & Budgets
- **Service `expenses-save`** : CRUD `expense_families`, `expense_budget_lines`, `expenses` (gère `currency`, `approval_status`, `approved_by`). Upload des documents dans `expense_attachments`.
- **Workflow d’approbation** : Edge Function `expenses-approval` qui change `approval_status`, renseigne `approved_by`, historise.
- Dashboard Achats = vues SQL (budget vs réel).

## 7. Factures
- **`invoices-issue`** : génère numéros (`CB-YYYYMMDD-####`), insère `invoices`, `invoice_clients`, `invoice_lines`, `invoice_status_history` (statut initial), `invoice_payments` facultatif.
- **`invoices-pay`** : enregistre paiements, met à jour `contact_balances`, ajoute une entrée `invoice_status_history`.
- Possibilité de lier une vente POS via référence `pos_cart_id` dans `invoice_lines` (optionnel).

## 8. Paramètres & Admin
- `user_preferences` synchronise transparence, fonds d’écran, notifications (JSON) et dépôt par défaut.
- Edge Function `assign-role` gère `user_roles`, rafraîchit `role_permissions_cache` et journalise dans `permission_audit_logs`.
- `wallpapers`/`file_assets` : service `wallpaper-manager` qui uploade + marque `is_current`.

## 9. Assets
- Wrapper Storage qui enregistre `file_assets`. Règles RLS vérifient ownership (`owner_type/id`).

## 10. RLS & Audit
- Policies lisent `role_permissions_cache` (ex : `catalog:write`).
- Triggers `set_audit_fields()` alimentent `created_by`, `updated_by`, `created_ip`, `updated_ip` via `auth.uid()` et header `x-forwarded-for` (accessible via `current_setting('request.headers', true)`).
- Fonction partagée `log_stock_movement` utilisée par POS/Shopify/Consignation pour garantir la traçabilité des sorties de stock.

## 11. Data migration & workflow global
1. Seed (`warehouses`, `roles`, `permissions`, `contact_types`).
2. Scripts d’import (produits, contacts) + migration legacy (`inventory_arrivals`, `consignment_allocations`, `sales` JSON, `cash_movements`).
3. Développement Edge Functions : `contacts-upsert`, `packs-save`, `inventory-receive`, `pos-checkout`, `consignment-loan`, `consignment-inventory-close`, `shopify-sync-*`, `expenses-save`, `expenses-approval`, `invoices-issue`, `assign-role`.
4. Tests E2E (simulate Supabase client) incluant la vérification automatique des `stock_movements` lors d’une commande.
