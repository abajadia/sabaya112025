# Checklist configuration Edge Functions & Front

## Edge Functions à implémenter
- `contacts-upsert`
- `packs-save`
- `inventory-receive`
- `consignment-loan`
- `consignment-inventory-close`
- `pos-session-open`
- `pos-session-close`
- `pos-checkout`
- `shopify-sync-*`
- `expenses-save`
- `expenses-approval`
- `invoices-issue`
- `assign-role`

## Écrans front à refondre
- Contacts (gestion contacts, terms, balances)
- Catalogue (produits, packs, items)
- Inventaire (arrivages, stock, mouvements)
- POS (toutes variantes : Sabaya, Charifa, Shopify, Consignation)
- Consignation (buffers, prêts, inventaires)
- Achats / Budgets
- Factures
- Settings / Admin (rôles, permissions, wallpaper)
- Shopify dashboards

## Tests / commandes avant livraison
- `npm run typecheck`
- `npm run build`
- Tests ciblés (`npm run test:shopify`, autres scripts selon module)
- QA manuelle sur les écrans impactés
