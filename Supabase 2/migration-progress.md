# Migration Supabase – état d’avancement

## Sources consultées
- `Supabase 2/000_base_schema.sql` pour vérifier que le schéma cible, les triggers (`set_audit_fields`, `log_stock_movement`) et la génération des policies RLS (`sync_permissions_policies`) sont déjà définis.
- `Supabase 2/complete_migration.md` pour la liste exhaustive des étapes attendues.
- `Supabase 2/schema-code-strategy.md` pour les fonctions/RPC et workflows cibles.
- Interrogations PostgREST via MCP Supabase (ex. `GET /contacts?select=id&limit=1`) afin de déterminer quelles tables *v2* contiennent déjà des données.

## Étapes déjà réalisées (constatées)
1. **Schéma cible déployé** – toutes les tables/enum décrites dans `000_base_schema.sql` existent côté Supabase, avec déclencheurs et policies prêts à être exécutés (`log_stock_movement`, `rebuild_stock_levels_from_inbound`, `sync_permissions_policies`, etc.).
2. **Données de référence copiées (plan §3.1)** – les tables conservées depuis le legacy présentent déjà des enregistrements :  
   - `GET /admin_roles?select=id&limit=1 → [{ "id": "cc4f745e-…" }]`  
   - `GET /team_members?select=id&limit=1 → [{ "id": "2481482a-…" }]`  
   - `GET /contacts?select=id&limit=1 → [{ "id": "704673b3-…" }]`  
   - `GET /products?select=id&limit=1 → [{ "id": "026e96ed-…" }]`  
   - `GET /packs?select=id&limit=1 → [{ "id": "26099753-…" }]`  
   - `GET /wallpapers?select=id&limit=1 → [{ "id": "9570db3f-…" }]`
3. **POS & caisse partiellement migrés (plan §3.3)** – les tables `pos_sessions`, `pos_carts`, `pos_payments` et `cash_movements` renvoient déjà des lignes (`GET /pos_carts?select=id&limit=1 → 2cf58b12-…`, `GET /pos_sessions?select=id&limit=1 → e64d493b-…`, etc.), ainsi que `stock_levels` (`GET /stock_levels?select=product_id&limit=1 → 80b775ab-…`). Cela indique qu’une première passe de migration POS/caisse et un recalcul des stocks ont été exécutés.
4. **Synchronisation Shopify (legacy) encore active** – les tables historiques `shopify_shipments` et `shopify_sync_logs` contiennent toujours des données (`GET /shopify_shipments?select=sale_id&limit=1 → 004c3e87-…`, `GET /shopify_sync_logs?select=id&limit=1 → 3241dc17-…`), signe que l’ancien connecteur tourne encore pour assurer la continuité.
5. **Premier script de migration codé** – `scripts/supabase-migrations/modules/contacts.mjs` implémente réellement l’export legacy + l’upsert dans `contacts`/`contact_balances` (avec transactions par lot), contrairement aux autres modules encore marqués TODO.
6. **Guides et stratégie prêts** – les documents `complete_migration.md` et `schema-code-strategy.md` cadrent déjà l’ordre des scripts, les Edge Functions à écrire et les validations à prévoir.

## Étapes restant à exécuter
1. **Pré-requis & sauvegardes (§0-2)** – aucune preuve d’exécution des vérifications de secrets ni des dumps `.csv/.sql` n’est présente dans le repo ou dans Supabase, ces cases restent donc à cocher avant tout run en production.
2. **Scripts inventaire/stock (§3.2)** – `inbound_shipments`, `inbound_lines` et `stock_movements` sont encore vides (`GET … → []`), et la fonction `log_stock_movement` n’a pas encore d’historique. Les scripts de transformation `inventory_arrivals` → `inbound_*` et le recalcul incrémental `stock_movements` restent à écrire/tester.
3. **Consignation (§3.4)** – les tables `consignment_buffers`, `consignment_loans`, `consignment_inventory_lines` et `consignment_payments` ne contiennent encore aucune donnée (`GET … → []`), confirmant que la migration consignation et les Edge Functions associées sont en attente.
4. **Shopify normalisé (§3.5)** – `shopify_orders`, `shopify_order_lines` et `shopify_sync_states` sont vides, le mapping SKU ↔ alias n’a donc pas encore été propagé au nouveau modèle (les scripts `shopify-sync-*` version normalisée restent à développer selon `schema-code-strategy.md`).
5. **Scripts migrations restants** – hormis `migrateContacts`, les modules `scripts/supabase-migrations/modules/*.mjs` (`inventory.mjs`, `pos.mjs`, `catalog.mjs`, `consignment.mjs`, `shopify.mjs`, etc.) se limitent à compter les lignes legacy puis affichent `TODO`; il faut donc implémenter les INSERT/UPSERT côté cible et gérer les transactions/referential integrity.
6. **Edge Functions / RPC (§4 de `schema-code-strategy.md`)** – aucune des nouvelles fonctions listées (`contacts-upsert`, `packs-save`, `inventory-receive`, `pos-checkout`, etc.) n’existe encore sous `supabase/functions`, seules les fonctions legacy (`team-*`, `shopify-sync-*` actuels) sont présentes. Le backend Supabase doit encore être porté.
7. **Front-end & QA (§5-7)** – aucun commit n’indique le refactor complet des fenêtres (`src/features/*` continue à cibler les tables legacy telles que `inventory_stock`). Les tests automatisés/QA décrits n’ont pas été documentés, et aucune procédure de cutover (§7-8) n’a été enclenchée.

## À valider avant cutover
- Écrire/valider les scripts manquants (inventaire, consignation, Shopify) dans `scripts/supabase-migrations/`.
- Implémenter et tester les Edge Functions prévues (POS, consignation, achats, facturation).
- Refondre le front + exécuter `npm run typecheck` / `npm run build` sur la nouvelle pile avant de planifier la fenêtre de migration.

> Ce snapshot doit être mis à jour au fur et à mesure que les scripts ou Edge Functions sont livrés. Le moyen le plus fiable pour marquer une tâche « faite » reste d’ajouter soit une sortie de script dans `docs/`, soit un contrôle PostgREST montrant les nouvelles tables alimentées.
