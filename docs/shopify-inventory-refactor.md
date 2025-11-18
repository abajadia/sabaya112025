# Shopify / Inventory Refactor Blueprint

> Revue couvrant l’intégralité du code lié à Shopify, à l’inventaire, au catalogue et à la caisse.  
> Sources analysées :  
> - `supabase/functions/shopify-sync/index.ts` (tout le fichier ~900 lignes)  
> - `scripts/sync-shopify.mjs` (tout)  
> - SQL : `supabase/sales.sql`, `supabase/stock.sql`, `supabase/packs.sql`, `supabase/consignations*.sql`, `supabase/inventory_arrivals.sql`, `supabase/inventory_transfers.sql`  
> - Front : `src/features/pos/PosWindow.tsx`, `src/features/pos/components/ShopifyPOS.tsx`, `src/features/pos/components/*`, `src/shared/pos/*`  
> - Inventaire : `src/features/inventory/InventoryWindow.tsx` (+ sous-composants), `src/shared/utils/excel.ts`  
> - Catalogue : `src/features/catalog/CatalogWindow.tsx` (parties packs + produits)  
> - Caisse : `src/features/pos/components/Cash*`, triggers `create_cash_movement_on_sale`  

---

## 1. Constat détaillé

### 1.1 Ingestion Shopify (Edge Function + script CLI)
- **Monolithique et dupliqué** : l’Edge Function (`shopify-sync/index.ts`) gère à la fois la collecte Shopify, la résolution produits/packs, la création de ventes, les statistiques et les logs. Le script CLI (`scripts/sync-shopify.mjs`) recopie quasiment la même logique (mapping, heuristiques packs, calcul des zones). Aucune librairie partagée ⇒ corrections à faire en plusieurs endroits.
- **Classification Casa/Tétouan dispersée** : logique basée sur les décimales de `shipping_fee` apparait dans l’Edge Function (`resolveDepotForOrder`), le script CLI, le POS (`PosWindow.tsx:730-889`) et l’Inventaire (`InventoryWindow.tsx:1243-2830`). Chaque version a ses garde-fous (cutoff du 10 nov, fallback, etc.) mais elles divergent facilement.
- **Gestion des packs** : la résolution (`prepareSyncPayload` dans l’Edge Function) crée des packs “shadow” quand un nom ressemble à un pack mais n’est pas trouvé. Ce comportement n’est pas repris par le script CLI ⇒ incohérences possibles selon la source de sync.
- **Débogage limité** : pas de table de logs persistante ni de mécanisme d’idempotence. Si la sync plante au milieu, difficile de savoir quelles transactions ont été insérées.
- **Pas de tests** : aucune couverture automatisée pour les heuristiques (shopify labels, packs, shipping zones).

### 1.2 Modèle Supabase / stocks
- **`inventory_stock` reconstruit sans les ventes** (`supabase/stock.sql`). Le `refresh_inventory_stock` ne prend que les arrivages validés + transferts. Les ventes sont appliquées via le trigger `trg_sales_stock` (`supabase/sales.sql`), mais à chaque refresh (arrivage ou transfert), l’effet des ventes doit être rejoué à partir des `sales.line_items`. ⇒ stocks Shopify souvent faux après un nouvel arrivage tant que le journal des mouvements n’est pas complet.
- **Fonction `resolve_sale_stock_depot` récente** : corrige la déduction côté trigger, mais n’est pas encore utilisée pour rejouer l’historique ou pour recalculer `inventory_stock`.
- **Pas de journal des mouvements** : on déduit directement `inventory_stock`. Impossible de refaire l’historique sans relire toutes les tables sources.
- **Packs** : la fonction `sync_stock_on_sale` gère bien les packs, mais la structure des packs (`packs.items` JSON) peut contenir plusieurs clés (`productId`, `product_id`, etc.) ⇒ nettoyage souhaitable.

### 1.3 POS / Transactions
- `PosWindow.tsx` mélange logique UI et requêtes Supabase. Shopify Casa/Tétouan applique des filtres côté client pour masquer les ventes mal classées (cf. bloc `resolveDepot` local). C’est un “patch” qui masque les vrais problèmes de données et complexifie la maintenance.
- `ShopifyPOS.tsx` lit uniquement la table `sales` (limite 50). Pas de pagination réelle ni d’affichage des frais de livraison ou des statuts fulfillment.
- La caisse (`CashRegister`, `CashMovements`) ne s’applique qu’à Sabaya/Charifa (trigger `create_cash_movement_on_sale`), c’est cohérent mais la logique est éclatée dans plusieurs composants.

### 1.4 Inventaire (UI)
- `InventoryWindow.tsx` (~4500 lignes) gère tout : onglets Stock / Arrivages / Mouvements / Transferts. La section “Mouvements” reconstruit les ventes via `sales.line_items`, mais limitée à `MAX_SALE_HISTORY = 200`. Les ventes Shopify plus anciennes ne sont pas visibles.
- Les mouvements se basent sur les `sales.depot_id`. On vient d’ajouter des corrections côté front, mais l’état source Supabase reste hétérogène.
- Les stocks affichés dans l’onglet “Stock” proviennent directement de `inventory_stock` (via API `inventory_stock`). Tant que `refresh_inventory_stock` n’intègre pas les ventes, les chiffres restent faux malgré l’UI correcte.

### 1.5 Catalogue
- `CatalogWindow.tsx` permet d’éditer `shopify_name` pour les produits/packs, mais la synchronisation Shopify n’utilise pas un index dédié (juste Map par label). Il serait plus robuste d’ajouter des tables de correspondance (aliases, SKU).
- Aucune validation côté client sur la cohérence `shopify_name` (unicité, normalisation). Ce qui rend les correspondances heuristiques plus fragiles.

### 1.6 Caisse
- Trigger `create_cash_movement_on_sale` (dans `sales.sql`) crée des mouvements uniquement pour Sabaya/Charifa. Bon point, mais aucune vérification qu’une vente n’ait pas déjà été transformée en mouvement (idempotence). `cash_movements` sert aussi à d’autres flux (dépôts/retraits) gérés depuis `CashMovements.tsx`.

---

## 2. Objectifs de refonte
1. **Source de vérité unique** pour les règles Shopify (classification depot, matching packs/produits, shipping zones).
2. **Pipeline d’ingestion modulaire** (Edge Function + CLI) avec logs et tests.
3. **Stock calculé via un journal des mouvements** au lieu de triggers destructifs.
4. **Front-end simplifié** : API partagée, découpage logique/présentation, pagination réelle, données alignées.
5. **Observabilité** : logs structurés, commandes CLI claires, docs officielles.

---

## 3. Plan d’implémentation détaillé

### Phase 1 – Modules partagés & règles Shopify
1. **Créer `packages/shopify-core`** (workspace local) exposant :
   - `resolveDepot({ createdAt, shippingFee, fallbackDepot })`.
   - `normalizeShopifyLabel`, `matchCatalogEntry`, `isLikelyPack`.
   - Typages communs (`ShopifyOrder`, `PreparedSale`, etc.).
2. **Porter ce module en trois environnements** :
   - Deno (Edge) : via `import` depuis `./shared/shopify-core.ts` bundlé avec la fonction.
   - Node CLI : `import { ... } from '../packages/shopify-core'`.
   - Front : build ESM via alias `@/shared/shopify`.
   - SQL : exposer la règle `resolve_depot_sql(shipping_fee, created_at, fallback)` via un générateur (ou à défaut, re-écrire la même formule mais documenter qu’elle est auto-testée).
3. **Ajout de tests** :
   - `pnpm vitest packages/shopify-core`.
   - Cas : shipping 0, 0.01, 20.00, shipping null, date < cutoff, fallback `shopifyTetouan`.

### Phase 2 – Refactor Shopify Edge Function
1. **Découper `supabase/functions/shopify-sync/index.ts`** :
   - `env.ts` (lecture variables, validations).
   - `shopifyClient.ts` (fetch + pagination + rate limit).
   - `catalog/indexer.ts` (chargement produits/packs, Map).
   - `orders/prepare.ts` (transformer Shopify -> PreparedSale).
   - `db/upsert.ts` (écriture chunkée).
   - `logging.ts` (console + insertion `shopify_sync_logs`).
2. **Ajouter une table `shopify_sync_logs`** :
   ```sql
   create table shopify_sync_logs (
     id uuid primary key default gen_random_uuid(),
     started_at timestamptz not null default now(),
     duration_ms int,
     depot_id text,
     since timestamptz,
     orders_processed int,
     sales_upserted int,
     line_items_embedded int,
     shipments_upserted int,
     errors jsonb
   );
   ```
3. **Options de payload** :
   - `dryRun` → calcule tout mais n’upsert pas.
   - `onlyNewerThan` → forcer `created_at_min`.
   - `maxPages` pour debug.
4. **Validation** :
   - Rejeter les commandes sans `shipping_lines` mais loguer.
   - Drapeau `ignoredOrders` renvoyé au client.

### Phase 3 – Script CLI unifié
1. **Réutiliser les modules de la phase 2** (pas de code dupliqué).
2. Ajouter des commandes :
   - `node scripts/sync-shopify.mjs --since "2025-11-10T12:00:00+01:00" --dry-run`.
   - `--log-file sync.log`.
   - `--only-orders` / `--only-products`.
3. **Sortie** :
   - Table console (orders processed, packs créés, warnings).
   - Fichier JSON avec `unmatchedLines` et `errors`.

### Phase 4 – Journalisation & recalcul des stocks
1. **Créer table `stock_movements`** :
   ```sql
   create table stock_movements (
     id uuid primary key default gen_random_uuid(),
     product_id uuid not null,
     depot_id text not null,
     quantity numeric not null,
     kind text not null check (kind in ('arrival','return','transfer_in','transfer_out','sale','adjustment')),
     reference_id uuid,
     meta jsonb,
     occurred_at timestamptz not null
   );
   ```
2. **Triggers** :
   - `inventory_arrivals` → insère `arrival`/`return`.
   - `inventory_transfers` → insère `transfer_in/out`.
  - `sales.line_items` → insère `sale` (et `pack` éclaté en composants).
   - (Optionnel) `inventory_adjustments` → `adjustment`.
3. **Remplacer `refresh_inventory_stock`** :
   - Devient un simple `truncate + insert` depuis `stock_movements` (sum par product/depot).
   - Plus de dépendance directe aux arrivages/transferts.
4. **Script de migration** :
   - Rejouer l’historique en lisant arrivages/transferts/ventes existants et en alimentant `stock_movements`.
   - Vérifier qu’après rebuild, `inventory_stock` = somme des mouvements.
5. **Commande locale de secour** :
   - `npm run stocks:rebuild` enchaîne désormais `rebuild_stock_movements` puis `refresh_inventory_stock`.
   - À lancer après chaque sync Shopify ou incident de données pour réaligner les stocks avec le journal.

### Phase 5 – Frontend API Layer
1. **Créer `src/shared/api/supabaseClient.ts`** :
   - Fonctions `fetchSales({ depotId, since, includeShipping })`, `fetchShipments(saleIds)`, `fetchInventoryStock(depotId)`, etc.
   - Implémenter caching/stale-while-revalidate.
2. **POS (`PosWindow.tsx`)** :
   - Extraire la logique des transactions dans `useTransactions(depotId)`.
   - Pagination serveur (via range) au lieu de slice local.
   - Colonne “Livraison” affiche `shipping_fee` (déjà partiellement fait).
3. **ShopifyPOS** :
   - Réutiliser `useTransactions` mais mode lecture seule.
   - Ajouter filtres (date, status).
4. **Inventaire** :
   - Mouvements : consommer `stock_movements` (filtre par dépôt, période).
   - Onglet Stock : bouton “Rebuild” qui appelle `refresh_inventory_stock`.
   - Intréger la notion de “stock théorique vs réel” (après inventaire).

### Phase 6 – Catalogue & données Shopify
1. **Table `product_shopify_aliases`** :
   ```sql
   create table product_shopify_aliases (
     id uuid primary key default gen_random_uuid(),
     product_id uuid references public.products(id),
     alias text not null
   );
   ```
   Permet d’enregistrer tous les libellés possibles.
2. **Catalogue UI** :
   - Ajout champs alias + import depuis Shopify (auto-suggestion).
   - Validation (unicité par produit).
3. **Sync** :
   - `loadCatalogIndex` lit aussi les alias ⇒ matching plus fiable.

### Phase 7 – Caisse & rapports
1. **Idempotence** : `create_cash_movement_on_sale` vérifie qu’un mouvement `sale` n’existe pas déjà pour `sale_id`.
2. **Rapports Shopify** :
   - Nouveau composant `ShopifyReports.tsx` (ventes, shipping, marge).
   - Export CSV via `src/shared/utils/excel.ts`.

### Phase 8 – Documentation & outils
1. **Docs** :
   - `docs/shopify-sync.md`: expliquer Edge Function, CLI, commandes, variables env.
   - `docs/inventory.md`: stock_movements, refresh, comment diagnostiquer.
2. **Commandes NPM** :
   - `npm run sync:shopify -- --since ...`
   - `npm run stocks:rebuild`
   - `npm run test:shopify`
3. **Monitoring** :
   - Grafana/Metabase dashboards sur `shopify_sync_logs`, `stock_movements`.
   - Alertes Slack si sync échoue > X minutes.

---

## 4. Roadmap proposée

| Phase | Livrables | Prérequis |
| --- | --- | --- |
| 1 | Package `shopify-core`, tests resolvers | Aucun |
| 2 | Edge Function modulaire + logs | Phase 1 |
| 3 | Script CLI aligné | Phase 2 |
| 4 | Table `stock_movements`, nouveau refresh | Phase 1 (règles), backup DB |
| 5 | API Layer + POS/Inventaire refactor | Phases 1‑4 |
| 6 | Catalogue alias + matching robuste | Phase 2 (utilise index) |
| 7 | Caisse/rapports | Phase 5 |
| 8 | Docs + outils + monitoring | Toutes phases |

---

## 5. Points de vigilance
- **Temps d’exécution** du rebuild stock : prévoir scripts batch et exécutions hors production.
- **Migration des anciennes données** : écrire des scripts SQL pour corriger `sales.depot_id` et reclasser `stock_movements`.
- **Tests automatiques** : indispensable avant refactor Edge Function (mock Shopify).
- **Formation équipe** : documenter chaque commande pour éviter les syncs manuelles hasardeuses.

---

Ce plan repose sur la lecture complète des modules identifiés et fournit une feuille de route claire avant toute modification de code. Dès validation, on découpera chaque phase en tickets d’implémentation.***
