## Tentative dump legacy – 2024-11-18

Commande exécutée :
```bash
set -a && source .env.mcp && set +a
pg_dump "$LEGACY_DATABASE_URL" -a -t public.admin_roles -f supabase/backups/2024-11-18/admin_roles.sql
```

Résultat :
```
pg_dump: error: could not translate host name "db.jhsdlbgzqcwobszsfkdi.supabase.co" to address: nodename nor servname provided, or not known
```

Notes :
- Résolution DNS de `db.jhsdlbgzqcwobszsfkdi.supabase.co` échoue depuis l’environnement actuel (`nslookup` → “No answer”).
- Cette approche `pg_dump` reste à réaliser dès que l’accès réseau direct sera rétabli.

## Plan B – export via Supabase REST (PostgREST)

En attendant un accès direct au serveur Postgres, les données legacy ont été exportées via l’API Supabase (service role) avec `node scripts/backup-legacy.mjs supabase/backups/2024-11-18/postgrest`.

Résumé (fichiers NDJSON dans `supabase/backups/2024-11-18/postgrest/`) :

| Table | Lignes exportées |
| --- | --- |
| admin_roles | 3 |
| team_members | 4 |
| contacts | 20 |
| contact_balances | 0 |
| products | 19 |
| product_suppliers | 0 |
| product_aliases | 5 |
| packs | 7 |
| pack_items | 0 |
| wallpapers | 2 |
| inventory_stock | 19 |
| inventory_transfers | 0 |
| stock_movements | 0 |
| stock_movement_lines | 0 |
| consignment_allocations | 2 |
| consignment_buffers | 0 |
| consignment_loans | 0 |
| consignment_inventory_lines | 0 |
| consignment_payments | 0 |
| sales | 73 |
| sales_shopify_casa | 53 |
| sales_shopify_tetouan | 7 |
| cash_movements | 5 |
| shopify_shipments | 59 |
| shopify_sync_logs | 57 |
| shopify_sync_states | 0 |

⚠️ Ces exports JSON ne remplacent pas un dump SQL complet. Dès que possible, relancer `pg_dump` pour obtenir les fichiers `.sql.gz` correspondants.
