# Checklist migration Supabase (restant)

Chaque tâche restera décochée (`- [ ]`) tant que tu ne m’indiques pas qu’elle est validée. Je mettrai à jour ce fichier au fur et à mesure.

-## 1. Pré-requis & sauvegardes
- [x] Vérifier que tous les secrets requis (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SHOPIFY_API_*`) sont présents dans `.env.mcp` et `.env.shopify`.
  - Statut (2024-11-18): `.env.mcp` contient désormais `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, etc. Les clés `SHOPIFY_API_*` résident dans `.env.shopify` comme convenu.
- [x] S’assurer qu’un projet Supabase de staging est provisionné et accessible via la configuration MCP (`supabase` dans `cline_mcp_settings.json`), avec les credentials stockés dans les `.env` nécessaires.
  - Statut (2024-11-18): `cline_mcp_settings.json` liste bien un serveur `supabase` (commande `npm run mcp:supabase`) et nous l’utilisons déjà pour les requêtes PostgREST ✔️.
- [ ] Exporter/dumper les tables legacy critiques (`admin_roles`, `contacts`, `products`, `packs`, `team_members`, `wallpapers`, `inventory_*`, `consignment_*`, `sales*`, `cash_movements`, `shopify_*`) et stocker les fichiers sous `supabase/backups/<date>`.
  - Statut (2024-11-18): dossier `supabase/backups/2024-11-18/` créé. Tentative `pg_dump` → échec DNS (`db.jhsdlbgzqcwobszsfkdi.supabase.co`), voir README. Plan B réalisé : `node scripts/backup-legacy.mjs supabase/backups/2024-11-18/postgrest` exporte chaque table via l’API Supabase en `.jsonl`. Il reste à produire les dumps SQL (`.sql.gz`) dès que la résolution DNS sera opérationnelle.

## 2. Scripts de migration (supabase-migrations)
- [x] Implémenter `scripts/supabase-migrations/modules/admin.mjs` (roles, permissions, user_roles, wallpapers, user_preferences) avec transactions et upserts. → ✅ `scripts/supabase-migrations/modules/admin.mjs` migre désormais les rôles legacy (`admin_roles`/`team_members`/`wallpapers`) vers les nouvelles tables (`roles`, `permissions`, `role_permissions*`, `user_roles`, `user_preferences`).
- [ ] Implémenter `scripts/supabase-migrations/modules/catalog.mjs` (products, product_suppliers, product_aliases, packs, pack_items).
- [ ] Implémenter `scripts/supabase-migrations/modules/inventory.mjs` (inventory_arrivals → inbound_shipments/lines, inventory_transfers → stock_movements/lines, recalcul stock_levels).
- [ ] Implémenter `scripts/supabase-migrations/modules/pos.mjs` (sales partitions → pos_sessions, pos_carts, pos_cart_items, pos_payments, invocation `log_stock_movement`).
- [ ] Implémenter `scripts/supabase-migrations/modules/consignment.mjs` (consignment_allocations → consignment_buffers/loans/inventories/payments).
- [ ] Implémenter `scripts/supabase-migrations/modules/shopify.mjs` (shopify_shipments + JSON legacy → shopify_orders, shopify_order_lines, shopify_sync_states/logs normalisés).
- [ ] Implémenter `scripts/supabase-migrations/modules/expenses.mjs` et `invoices.mjs` si nécessaires (expenses*, invoices*, contact_balances).
- [ ] Ajouter un orchestrateur `scripts/supabase-migrations/run-all.mjs` finalisé qui enchaîne les modules avec options dry-run/commit + journalisation dans `docs/`.

## 3. Edge Functions / RPC
- [ ] Créer `supabase/functions/contacts-upsert` avec validations + audit.
- [ ] Créer `supabase/functions/packs-save`.
- [ ] Créer `supabase/functions/inventory-receive` et `inventory-transfer`.
- [ ] Créer `supabase/functions/pos-session-open`, `pos-session-close`, `pos-checkout`.
- [ ] Créer `supabase/functions/consignment-loan`, `consignment-inventory-close`.
- [ ] Créer `supabase/functions/shopify-sync-casa` & `shopify-sync-tetouan` version normalisée (écrit dans `shopify_orders`, `shopify_order_lines`, `log_stock_movement`).
- [ ] Créer `supabase/functions/expenses-save`, `expenses-approval`.
- [ ] Créer `supabase/functions/invoices-issue`, `invoices-pay`.
- [ ] Créer `supabase/functions/assign-role` (gestion permissions + cache).
- [ ] Ajouter tests automatisés (ex. `tests/supabase/*.test.ts`) pour chaque fonction critique, couvrant `log_stock_movement` et RLS.

## 4. Front-end
- [ ] Mettre à jour le client Supabase (`src/shared/supabaseClient.ts`) pour consommer les nouvelles RPC.
- [ ] Refondre `src/features/contacts` pour utiliser `contacts-upsert` + nouvelles tables.
- [ ] Refondre `src/features/catalog` pour `products`, `stock_levels`, `packs`, etc.
- [ ] Refondre `src/features/inventory` pour `inbound_shipments`, `stock_movements`, `stock_levels`.
- [ ] Refondre `src/features/POS` (Sabaya/Charifa/Shopify/Consignation) pour les nouvelles tables & RPC.
- [ ] Refondre `src/features/consignation` pour buffers, prêts, inventaires.
- [ ] Refondre `src/features/achats` & `src/features/budgets` pour `expenses_*`.
- [ ] Refondre `src/features/factures` pour `invoices_*`.
- [ ] Refondre `src/features/settings` (roles, wallpapers, user prefs).
- [ ] Mettre à jour dashboards Shopify pour les nouvelles tables (`shopify_orders`, `shopify_sync_logs`).

## 5. Validation & cutover
- [ ] Exécuter `npm run typecheck`, `npm run build` et la suite de tests Supabase.
- [ ] Documenter les résultats QA (POS, consignation, Shopify, achats, factures) dans `docs/`.
- [ ] Planifier la fenêtre de maintenance et rédiger la checklist opérationnelle (arrêt legacy, dump final, exécution scripts, déploiement Edge/Front).
- [ ] Réaliser le cutover (exécution scripts, déploiement) puis monitorer 48h (logs Shopify/POS) avec rapport.
- [ ] Nettoyer les tables legacy et mettre à jour la documentation (`AGENTS.md`, README, docs internes).
