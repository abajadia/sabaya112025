begin;

-- Ensure new tables are preserved under *_new names
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'contacts')
     AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'contacts_new') THEN
    EXECUTE 'alter table public.contacts rename to contacts_new';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'products')
     AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'products_new') THEN
    EXECUTE 'alter table public.products rename to products_new';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'packs')
     AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'packs_new') THEN
    EXECUTE 'alter table public.packs rename to packs_new';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'pack_items')
     AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'pack_items_new') THEN
    EXECUTE 'alter table public.pack_items rename to pack_items_new';
  END IF;
END $$;

-- Drop legacy views if they exist
DROP VIEW IF EXISTS public.contacts cascade;
DROP VIEW IF EXISTS public.products cascade;
DROP VIEW IF EXISTS public.packs cascade;

-- Contacts legacy view
CREATE VIEW public.contacts AS
SELECT
  cn.id,
  cn.created_at,
  cn.display_name AS full_name,
  cn.company_name AS company,
  cn.type::text AS category,
  cn.phone,
  cn.email,
  cn.role_title AS role,
  cn.ice,
  cn.city,
  cn.solde_initial AS initial_balance_mad,
  cn.note AS notes,
  cn.address
FROM public.contacts_new cn;

-- Products legacy view
CREATE VIEW public.products AS
SELECT
  pn.id,
  pn.name,
  pn.image_url AS image,
  pn.price_ttc AS price,
  '[]'::jsonb AS items,
  pn.created_at,
  pn.updated_at,
  pn.shopify_name
FROM public.products_new pn;

-- Packs legacy view
CREATE VIEW public.packs AS
WITH pack_items_json AS (
  SELECT
    pi.pack_id,
    jsonb_agg(
      jsonb_build_object(
        'product_id', pi.product_id,
        'quantity', pi.quantity,
        'position', pi.position
      ) ORDER BY pi.position
    ) AS items
  FROM public.pack_items_new pi
  GROUP BY pi.pack_id
)
SELECT
  pk.id,
  pk.name,
  pk.photo_url AS image,
  pk.price_ttc AS price,
  COALESCE(pij.items, '[]'::jsonb) AS items,
  pk.created_at,
  pk.updated_at,
  pk.shopify_name
FROM public.packs_new pk
LEFT JOIN pack_items_json pij ON pij.pack_id = pk.id;

commit;
