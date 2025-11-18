# Shopify → Supabase Sync

The `scripts/sync-shopify.mjs` helper pulls Admin API data from the Shopify store and mirrors it into Supabase so the desktop app can use it offline.

## Prerequisites
- Create a custom/private Shopify app with Admin API access (read access for Products, Orders, Customers, Fulfillment).
- Copy the shop domain and Admin access token.
- Grab the Supabase service role key for the target project (never expose it in client code).

## Environment
Create a `.env.shopify` file based on `.env.shopify.example`:

```ini
SHOPIFY_SHOP_DOMAIN=sabayacosmetics.com
SHOPIFY_ACCESS_TOKEN=shpat_...
SHOPIFY_API_KEY=...          # optional, only needed for future extensions
SHOPIFY_API_SECRET=...       # optional
SHOPIFY_API_VERSION=2025-10
SHOPIFY_DEFAULT_DEPOT=shopifyCasa
SHOPIFY_ORDER_START_DATE=2025-10-22

SUPABASE_URL=https://YOUR-PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=service-role-key
```

The script also loads `.env.mcp` and `.env.local` if they exist, so you can keep Supabase credentials centralised there.

## Running the sync

```bash
npm run sync:shopify
```

The script performs the following steps:
1. Fetches all products and orders (status `any`) from Shopify using cursor pagination.
2. Matches Shopify produits et packs : priorité aux correspondances exactes sur `shopify_name`, sinon sur le nom catalogue, puis similarité floue (stop-words retirés). Les produits Shopify qui correspondent à un pack existant sont liés à ce pack et ne créent plus de doublons dans `products`.
3. Derives deterministic UUIDs from Shopify IDs so rerunning the sync updates existing rows instead of duplicating orders.
4. Upserts/updates :
   - `public.products` (basic catalogue data, incluant le champ `shopify_name`).
   - `public.sales` (colonnes financières + champ `line_items` JSON).
   - `public.packs` (mise à jour du champ `shopify_name` sur les packs appariés).
   - `public.shopify_shipments` (shipping address, shipping lines, shipping fees, shipping zone, shipping postal code, fulfillments, tracking numbers, raw order JSON).

If you maintain separate depots per region, override `SHOPIFY_DEFAULT_DEPOT`.

## Manual verification
1. In Supabase Studio, confirm new rows exist in `products`, `sales` (avec `line_items` renseigné), et `shopify_shipments` (vérifier `shipping_fee`, `shipping_zone`, `shipping_postal_code`).
2. In the desktop app, open the Shopify POS window and ensure recent orders appear.
3. Spot-check a few orders: totals, customer names, and shipment tracking should match Shopify.

## Notes
- Shipping line items (without `product_id`) and their aggregated fees are stored only inside `shopify_shipments`.
- Les contacts Shopify ne sont plus synchronisés automatiquement ; les ventes e-commerce utilisent uniquement les informations de commande (notes, adresse) sans renseigner `contact_id`.
- `shipping_zone` est déduit des codes postaux/local delivery Shopify pour retourner `Zone 1`, `Zone 1 tetouan`, `Zone 2`, `Zone 3` ou `Zone 4`. Si aucun motif ne correspond, on retombe sur l'intitulé du tarif (ex. `Free Delivery`).
- `shipping_postal_code` est stocké de façon normalisée (majuscules, espaces retirés) pour faciliter les filtres et correspondances futures. La valeur d'origine reste disponible dans `shipping_address`. En absence de code postal sur l'adresse de livraison, on retombe sur l'adresse de facturation ou celles du client Shopify.
- Si les zones ou codes postaux évoluent côté Shopify, mettre à jour la constante `SHIPPING_ZONE_RULES` dans `scripts/sync-shopify.mjs`.
- Re-running the script is idempotent; it updates existing rows using deterministic UUIDs.
- The script respects Shopify rate limits by using native cursor pagination without parallel requests.

## Edge Function deployment & troubleshooting

The refresh button in the desktop POS calls the Supabase Edge Function `shopify-sync`. Deploy (or redeploy) it whenever you update `supabase/functions/shopify-sync/index.ts` or new environments are created:

```bash
npx supabase functions deploy shopify-sync --project-ref <project-ref>
```

If the UI reports CORS errors such as _“Failed to send a request to the Edge Function”_, it usually means the endpoint returned a 404 because the function is absent. Redeploy it and confirm that the `OPTIONS` preflight succeeds (status 204) on `https://<project>.supabase.co/functions/v1/shopify-sync`.
