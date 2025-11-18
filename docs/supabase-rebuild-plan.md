# Plan détaillé de reconstruction Supabase

## 0. Hypothèses globales
- Base PostgreSQL gérée par Supabase, version >= 15, avec Row-Level Security (RLS) activée par défaut.
- Toute donnée doit être traçable (audit tables, champs `created_at`, `updated_at`, `created_by`, `updated_by`).
- Utilisation de `uuid` comme clé primaire par défaut, sauf tables de jointure nécessitant composite key.
- Tous les modules doivent être isolés via schéma `public` + éventuellement `admin` pour logs.
- Mise en place d’extensions : `pgcrypto` (UUID), `pg_trgm` (recherche), `postgis` si géoloc (option), `ltree` (catégories hiérarchiques).

## 1. Modèle Contacts & Organisations
1.1 Tables principales
- `contacts` (uuid, display_name, type enum [client, fournisseur, consignation, équipe, prestataire, e-commerce, beauty, grossiste], société, téléphone, email, fonction, ice, ville, adresse, note, solde_initial, solde_initial_sign (boolean), flags (JSONB), status, created/updated).
- `contact_categories` (catalogue) ou enum si fixe.
- `contact_tags` pour multi-classification future.
1.2 Informations financières
- `contact_balances` (contact_id, balance_type [client, fournisseur, consignation], amount, currency, last_reconciled_at).
- `contact_payment_terms` (contact_id, payment_condition_text, default_due_days).
1.3 Audit
- Trigger pour historiser modifs sensibles (table `audit_contact_changes`).

## 2. Catalogue Produits & Packs
2.1 Tables de base
- `products` (uuid, name, sku, shopify_name, barcode, category_id, supplier_id, price_ttc numeric(x,2), default_margin, active, description, image_url, created/updated).
- `product_categories` (uuid, parent_id, name, slug, sort_order).
- `product_suppliers` FK vers `contacts` (type fournisseur).
2.2 Alias Shopify
- `product_aliases` (uuid, product_id, alias_text, shopify_variant_id, created_at).
2.3 Alertes stock
- `warehouses` (uuid, name, type enum [sabaya, charifa, consignation, shopify_casa, shopify_tetouan], address, timezone, settings JSONB).
- `product_alerts` (warehouse_id, product_id, alert_threshold int).
2.4 Galerie/Assets
- `product_images` (uuid, product_id, file_path, is_primary boolean).
2.5 Packs
- `packs` (uuid, name, shopify_name, price_ttc, photo_url, description, active, created/updated).
- `pack_items` (pack_id, product_id, quantity numeric(6,2), position, inclusion_type enum).
- Vue matérialisée ou fonction pour calculer `pack_price_normal = SUM(product.price_ttc * quantity)` et `pack_discount`.
- `pack_aliases` si déclinaisons Shopify spécifiques.

## 3. Stocks & Inventaires
3.1 Stock central
- `stock_levels` (product_id, warehouse_id, quantity_on_hand numeric, quantity_reserved, average_cost, last_inventory_at).
3.2 Arrivages
- `inbound_shipments` (uuid, supplier_id, type enum [commande, retour], status enum [brouillon, commande, arrivage, validée], reference_code, requested_at, received_at, created_by).
- `inbound_lines` (shipment_id, product_id, quantity, cost_unit, warehouse_distributions JSONB, notes).
3.3 Mouvements internes
- `stock_movements` (uuid, movement_type enum [mouvement, transfert, ajustement], source_warehouse_id, target_warehouse_id, reason, status, created_by, approved_by, created_at, processed_at).
- `stock_movement_lines` (movement_id, product_id, quantity, cost_unit, metadata JSONB).
3.4 Inventaires consignation
- `consignment_buffers` (uuid, partner_contact_id, product_id, quantity_buffer, created_at, updated_at) → correspond au tableau intermédiaire avant déclaration.
- `consignment_loans` (uuid, partner_contact_id, product_id, quantity_total, value_total, last_declared_at).
- `consignment_inventories` (uuid, partner_contact_id, declared_at, declared_by, total_paid, payment_mode enum, notes).
- `consignment_inventory_lines` (inventory_id, product_id, stock_pret, stock_reel, vendu, discount_rate, line_value, rest_to_pay).
- Triggers : décrémenter `stock_levels` pour warehouse consignation uniquement lorsque `inventory_lines.vendu` > 0.

## 4. POS & Caisse
4.1 Panier/POS classique
- `pos_sessions` (uuid, warehouse_id, opened_at, opened_by, opening_balance, closed_at, closed_by, closing_balance, expected_balance, discrepancy, notes).
- `pos_carts` (uuid, session_id, customer_id, state enum [draft, checked_out, canceled], payment_mode enum, total_gross, total_discount, total_net, created_at).
- `pos_cart_items` (cart_id, product_id, quantity, unit_price, discount_value, row_total).
- `pos_payments` (cart_id, payment_mode, amount, payment_ref, paid_at).
4.2 Consignation POS
- `consignment_payments` (inventory_id, amount_paid, payment_mode, paid_at, cashier_id).
- Lien vers `cash_registers` (table listant les caisses physiques : sabaya, consignation, etc.).
4.3 Shopify connectors
- `shopify_sync_states` (warehouse_id, last_synced_at, status, token refs).
- `shopify_orders` (uuid, warehouse_id, shopify_order_id, status, total, shipping_fee, net_amount, synced_at).
- `shopify_order_lines` (order_id, product_id, quantity, price, discount, shipping) ou mapping via SKU.

## 5. Achats & Budgets
5.1 Catalogues de dépenses
- `expense_families` (uuid, name, cadence enum, nature enum, metric_label, description).
- `expense_budget_lines` (uuid, family_id, cadence_period (month), budget_amount, currency, created_at).
5.2 Dépenses réelles
- `expenses` (uuid, family_id, supplier_id, description, cadence_period, amount_actual, status enum [planifié, validé], attachment_url).
- `expense_logs` pour historique de modifications.

## 6. Factures & Clients B2B
6.1 Métadonnées factures
- `invoices` (uuid, invoice_number, source enum [vente_caisse, facture_vierge], emission_date, due_date, payment_condition_text, signature_url, stamp_url, total_estimated, total_net, status enum [draft, issued, paid], created_by).
- `invoice_clients` (invoice_id, contact_id, legal_name, address, phone, email, ice).
- `invoice_lines` (invoice_id, product_id nullable, description, quantity, unit_price, tax_rate, discount_value, line_total).
- `invoice_payments` (invoice_id, payment_mode, amount, paid_at, reference).

## 7. Rapports, Finances & KPI (structure en attente)
- Préparer tables fact/dim même si UI inactive.
- `financial_snapshots` (uuid, snapshot_type, period, kpi JSONB) pour CA/marge/cash.
- `report_exports` (uuid, report_name, generated_at, file_path).

## 8. Paramètres & Administration
8.1 Préférences UI
- `user_preferences` (user_id, transparency_level, wallpaper_id, default_warehouse_id, filters JSONB).
- `wallpapers` (uuid, file_path, active boolean).
8.2 Gestion des rôles
- `roles` (uuid, name, description).
- `permissions` (uuid, module, action, description).
- `role_permissions` (role_id, permission_id, access_level).
- `user_roles` (user_id, role_id, assigned_at).
- `permission_audit_logs` (uuid, actor_id, role_id, change_payload, created_at).

## 9. Assets & Fichiers
- `file_assets` (uuid, owner_type, owner_id, file_path, mime_type, metadata JSONB).
- Utilisation de Supabase Storage via bucket dédiés (fond d'écran, signatures, produits).

## 10. Triggers, vues et automatisations clés
- Vues matérialisées : stock par dépôt, valeur stock, KPI consignation, pack_price_normal.
- Triggers : recalcul pack remise, décrément stock consignation lors d’une déclaration, mise à jour `warehouse_inventory_stats`.
- Fonctions : génération numéro de facture `CB-YYYYMMDD-####`, calcul CA mensuel consignation, Bilan caisse.

## 11. Sécurité & RLS
- Politique RLS par rôle : Admin (full), Manager (lecture/écriture sur modules attribués), Consignation (accès restreint aux partenaires), POS (accès dépôts assignés).
- Colonnes `created_by`, `updated_by` alimentées via triggers `auth.uid()`.

## 12. Roadmap SQL (ordre recommandé)
1. Bases partagées : `contacts`, `warehouses`, `products`, `product_categories`, `roles/permissions`.
2. Catalogue & alias : `product_aliases`, `product_images`, `packs`, `pack_items`.
3. Stock & inventaire : `stock_levels`, `inbound_shipments`, `stock_movements`, `consignment_buffers`.
4. POS & caisse : `pos_sessions`, `pos_carts`, `pos_payments`, caisse consignation.
5. Consignation déclarations : `consignment_inventories`, `consignment_inventory_lines`, `consignment_payments`.
6. Achats & budgets : `expense_families`, `expense_budget_lines`, `expenses`.
7. Factures & clients : `invoices`, `invoice_lines`, `invoice_payments`.
8. Shopify connectors & rapports : `shopify_orders`, `financial_snapshots`.
9. Paramètres & assets : `wallpapers`, `user_preferences`, `file_assets`.

## 13. Checklist de livraison pour chaque étape
- [ ] Définir schémas et contraintes FK.
- [ ] Renseigner RLS et rôles pour les tables créées.
- [ ] Ajouter triggers d’audit (`created_at`, `updated_at`, `created_by`).
- [ ] Écrire scripts d’initialisation (catégories, rôles, dépôts seed).
- [ ] Tester via scripts SQL (insert/select) et documenter via README.

