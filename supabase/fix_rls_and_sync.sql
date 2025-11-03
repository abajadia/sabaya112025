-- ============================================================================
-- CORRIGER RLS ET SYNCHRONISER LES STOCKS
-- ============================================================================

-- 1. Supprimer les vues
DROP VIEW IF EXISTS public.inventory_stock_by_depot CASCADE;
DROP VIEW IF EXISTS public.stock_dashboard CASCADE;

-- 2. Vérifier si la table existe, sinon la créer
CREATE TABLE IF NOT EXISTS public.inventory_stock (
  product_id uuid NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  product_name text,
  product_category text,
  sale_price numeric(14,2),
  depot_quantities jsonb NOT NULL DEFAULT '{}'::jsonb,
  depot_alerts jsonb DEFAULT '{}'::jsonb,
  total_quantity numeric(18,4) DEFAULT 0,
  unit_cost numeric(18,6) DEFAULT 0,
  total_cost numeric(20,6) DEFAULT 0,
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT inventory_stock_pk PRIMARY KEY (product_id)
);

-- 3. Activer RLS avec politiques permissives
ALTER TABLE public.inventory_stock ENABLE ROW LEVEL SECURITY;

-- Supprimer toutes les anciennes politiques
DROP POLICY IF EXISTS "anon_read_inventory_stock" ON public.inventory_stock;
DROP POLICY IF EXISTS "public_read_inventory_stock" ON public.inventory_stock;
DROP POLICY IF EXISTS "authenticated_write_inventory_stock" ON public.inventory_stock;
DROP POLICY IF EXISTS "allow_all_inventory_stock" ON public.inventory_stock;
DROP POLICY IF EXISTS "inventory_stock_authenticated_all" ON public.inventory_stock;

-- Nouvelle politique permissive pour tout le monde (lecture ET écriture)
-- Comme pour products, contacts, etc.
CREATE POLICY "inventory_stock_authenticated_all"
  ON public.inventory_stock
  FOR ALL
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

-- 4. Fonction de synchronisation mise à jour
DROP TRIGGER IF EXISTS trg_inventory_arrivals_stock ON public.inventory_arrivals;
DROP TRIGGER IF EXISTS trg_inventory_transfers_stock ON public.inventory_transfers;
DROP FUNCTION IF EXISTS public.sync_inventory_stock() CASCADE;
DROP FUNCTION IF EXISTS public.refresh_inventory_stock() CASCADE;
CREATE OR REPLACE FUNCTION public.refresh_inventory_stock()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Use TRUNCATE so safeupdate does not reject bulk refreshes.
  TRUNCATE TABLE public.inventory_stock;

  WITH default_depots AS (
    -- Keep this list aligned with the depot ids exposed in the desktop app.
    SELECT jsonb_object_agg(depot_id, to_jsonb(0)) AS zero_map
    FROM (VALUES
      ('sabaya'),
      ('charifa'),
      ('consignations'),
      ('shopifyCasa'),
      ('shopifyTetouan')
    ) AS depots(depot_id)
  ),
  arrival_events AS (
    SELECT
      ia.product_id,
      (kv.key)::text AS depot_id,
      (kv.value)::numeric AS qty,
      ia.unit_cost,
      COALESCE(ia.updated_at, ia.created_at, now()) AS event_ts
    FROM public.inventory_arrivals ia
      CROSS JOIN jsonb_each_text(ia.depot_quantities) kv
    WHERE ia.product_id IS NOT NULL
      AND (kv.value)::numeric > 0
      AND (
        ia.arrival_type = 'return'
        OR (ia.arrival_type = 'order' AND ia.arrival_stage = 'validated')
      )
  ),
  arrival_cumulative AS (
    SELECT
      product_id,
      depot_id,
      SUM(qty) AS total_qty,
      SUM(qty * unit_cost) AS total_cost_basis,
      CASE WHEN SUM(qty) > 0 THEN SUM(qty * unit_cost) / SUM(qty) ELSE 0 END AS weighted_unit_cost,
      MAX(event_ts) AS last_stock_update_at
    FROM arrival_events
    GROUP BY product_id, depot_id
  ),
  transfer_events AS (
    SELECT
      it.product_id,
      it.from_depot AS depot_id,
      (-1 * it.quantity)::numeric AS qty,
      COALESCE(it.updated_at, it.created_at, now()) AS event_ts
    FROM public.inventory_transfers it
    WHERE it.product_id IS NOT NULL
      AND it.status = 'completed'
  UNION ALL
    SELECT
      it.product_id,
      it.to_depot AS depot_id,
      (it.quantity)::numeric AS qty,
      COALESCE(it.updated_at, it.created_at, now()) AS event_ts
    FROM public.inventory_transfers it
    WHERE it.product_id IS NOT NULL
      AND it.status = 'completed'
  ),
  transfer_cumulative AS (
    SELECT
      product_id,
      depot_id,
      SUM(qty) AS total_qty,
      MAX(event_ts) AS last_transfer_at
    FROM transfer_events
    GROUP BY product_id, depot_id
  ),
  combined AS (
    SELECT
      COALESCE(ac.product_id, tc.product_id) AS product_id,
      COALESCE(ac.depot_id, tc.depot_id) AS depot_id,
      COALESCE(ac.total_qty, 0) + COALESCE(tc.total_qty, 0) AS total_qty,
      COALESCE(ac.total_cost_basis, 0) AS total_cost_basis,
      COALESCE(ac.weighted_unit_cost, 0) AS weighted_unit_cost,
      GREATEST(
        COALESCE(ac.last_stock_update_at, 'epoch'::timestamptz),
        COALESCE(tc.last_transfer_at, 'epoch'::timestamptz)
      ) AS last_stock_update_at
    FROM arrival_cumulative ac
    FULL OUTER JOIN transfer_cumulative tc
      ON tc.product_id = ac.product_id AND tc.depot_id = ac.depot_id
  ),
  aggregated AS (
    SELECT
      c.product_id,
      jsonb_object_agg(c.depot_id, round(c.total_qty, 4)) AS depot_quantities,
      SUM(c.total_qty) AS total_quantity,
      SUM(c.total_cost_basis) AS total_cost,
      CASE WHEN SUM(c.total_qty) > 0 THEN SUM(c.total_cost_basis) / SUM(c.total_qty) ELSE 0 END AS avg_unit_cost,
      MAX(c.last_stock_update_at) AS updated_at
    FROM combined c
    GROUP BY c.product_id
  ),
  all_products AS (
    SELECT
      p.id AS product_id,
      p.name AS product_name,
      p.category AS product_category,
      CASE WHEN p.price IS NOT NULL THEN round(p.price::numeric, 2) ELSE NULL END AS sale_price,
      COALESCE(p.stock_alerts, '{}'::jsonb) AS depot_alerts
    FROM public.products p
  )
  INSERT INTO public.inventory_stock (
    product_id, product_name, product_category, sale_price,
    depot_quantities, depot_alerts, total_quantity, unit_cost, total_cost, updated_at
  )
  SELECT
    ap.product_id,
    ap.product_name,
    ap.product_category,
    ap.sale_price,
    COALESCE(dd.zero_map, '{}'::jsonb) || COALESCE(agg.depot_quantities, '{}'::jsonb),
    ap.depot_alerts,
    COALESCE(round(agg.total_quantity, 4), 0),
    COALESCE(round(agg.avg_unit_cost, 6), 0),
    COALESCE(round(agg.total_cost, 6), 0),
    COALESCE(agg.updated_at, now())
  FROM all_products ap
  CROSS JOIN default_depots dd
  LEFT JOIN aggregated agg ON agg.product_id = ap.product_id;

  RETURN;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_inventory_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.refresh_inventory_stock();
  RETURN null;
END;
$$;

CREATE TRIGGER trg_inventory_arrivals_stock
  AFTER INSERT OR UPDATE OR DELETE ON public.inventory_arrivals
  FOR EACH STATEMENT EXECUTE FUNCTION public.sync_inventory_stock();

CREATE TRIGGER trg_inventory_transfers_stock
  AFTER INSERT OR UPDATE OR DELETE ON public.inventory_transfers
  FOR EACH STATEMENT EXECUTE FUNCTION public.sync_inventory_stock();

-- 6. Fonction de synchronisation des alertes
CREATE OR REPLACE FUNCTION public.sync_product_alerts_to_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.inventory_stock
  SET
    depot_alerts = COALESCE(NEW.stock_alerts, '{}'::jsonb),
    sale_price = CASE WHEN NEW.price IS NOT NULL THEN ROUND(NEW.price::numeric, 2) ELSE NULL END,
    product_name = NEW.name,
    product_category = NEW.category,
    updated_at = now()
  WHERE product_id = NEW.id;

  -- Si le produit n'existe pas encore dans inventory_stock, l'insérer
  IF NOT FOUND THEN
    INSERT INTO public.inventory_stock (
      product_id, product_name, product_category, sale_price,
      depot_quantities, depot_alerts, total_quantity, unit_cost, total_cost
    ) VALUES (
      NEW.id, NEW.name, NEW.category,
      CASE WHEN NEW.price IS NOT NULL THEN ROUND(NEW.price::numeric, 2) ELSE NULL END,
      '{}'::jsonb,
      COALESCE(NEW.stock_alerts, '{}'::jsonb),
      0, 0, 0
    );
  END IF;

  RETURN NEW;
END;
$$;

-- 7. Trigger sur products
DROP TRIGGER IF EXISTS trg_products_alerts_to_stock ON public.products;
CREATE TRIGGER trg_products_alerts_to_stock
  AFTER INSERT OR UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_product_alerts_to_stock();

-- 8. Synchroniser maintenant (rafraîchir immédiatement la table)
SELECT public.refresh_inventory_stock();

-- 9. Vérification
SELECT
  product_name,
  depot_quantities,
  depot_alerts,
  total_quantity,
  sale_price
FROM public.inventory_stock
ORDER BY total_quantity DESC, product_name
LIMIT 15;

-- Statistiques
SELECT
  COUNT(*) AS total_produits,
  COUNT(*) FILTER (WHERE total_quantity > 0) AS avec_stock,
  COUNT(*) FILTER (WHERE total_quantity = 0) AS sans_stock
FROM public.inventory_stock;

-- Dépôts
SELECT DISTINCT jsonb_object_keys(depot_quantities) AS depot
FROM public.inventory_stock
WHERE depot_quantities != '{}'::jsonb;
