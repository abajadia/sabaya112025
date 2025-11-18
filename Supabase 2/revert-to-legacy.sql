begin;

-- Restore legacy contacts table
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'contacts_legacy'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'contacts'
    ) THEN
      EXECUTE 'alter table public.contacts rename to contacts_new';
    END IF;
    EXECUTE 'alter table public.contacts_legacy rename to contacts';
  END IF;
END $$;

DROP TABLE IF EXISTS public.contact_balances;
DROP TABLE IF EXISTS public.contact_payment_terms;
DROP TABLE IF EXISTS public.contact_types;

-- Restore legacy products table
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'products_legacy'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'products'
    ) THEN
      EXECUTE 'alter table public.products rename to products_new';
    END IF;
    EXECUTE 'alter table public.products_legacy rename to products';
  END IF;
END $$;

-- Restore legacy packs table
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'packs_legacy'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'packs'
    ) THEN
      EXECUTE 'alter table public.packs rename to packs_new';
    END IF;
    EXECUTE 'alter table public.packs_legacy rename to packs';
  END IF;
END $$;

DROP TABLE IF EXISTS public.pack_items;

commit;
