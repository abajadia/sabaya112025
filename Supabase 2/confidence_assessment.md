# Évaluation finale avant remplacement du code & de l’ancienne base

## 1. État des documents
- ✅ `current-code-logic.md`, `current-db-schema.md`, `comparison.md` fournissent un panorama fidèle de l’existant (UI + SQL).
- ✅ `000_base_schema.sql`, `schema-code-strategy.md`, `refinement-plan.md`, `diagnostic.md` et `schema-code-strategy.md` remis à jour intègrent les besoins consignation/POS/audit.
- ⚠️ Reste à définir les triggers/fonctions `set_audit_fields()` (actuellement TODO) ainsi que les policies RLS détaillées (mentionnées mais non écrites). Indispensables avant suppression du legacy.

## 2. Données & migrations
- ⚠️ Aucun script de migration n’a encore été écrit (ex : `inventory_arrivals` → `inbound_shipments`, `sales` JSON → `pos_carts`, `cash_movements` → nouvelle table). Les documents listent les étapes mais pas le code.
- ⚠️ Plan de sauvegarde/restauration absent : il faudra snapshotter les tables legacy avant suppression.

## 3. Implémentation applicative
- ⚠️ Front-end actuel reste branché sur les tables legacy (`products`, `inventory_stock`, `consignment_allocations`, `sales`, `cash_movements`). Supprimer le code ou la base rendrait l’app inutilisable tant que les Edge Functions et nouvelles APIs ne sont pas implémentées.
- ✅ Les documents expliquent comment réécrire les services (`pos-checkout`, `consignment-loan`…) mais aucune Edge Function n’existe encore.

## 4. Recommandation
- Ne pas supprimer immédiatement l’ancien code/base. Il manque encore :
  1. Les scripts de migration de données.
  2. Les triggers RLS/audit `set_audit_fields()` et policies concrètes.
  3. Les Edge Functions/RPC qui exploitent le nouveau schéma.
  4. Un plan de tests/migration en environnement staging.

**Conclusion** : la documentation est prête, mais l’implémentation technique (SQL triggers/RLS, migrations, services) reste à faire. Garder le legacy en place jusqu’à ce que ces éléments soient développés et validés. EOF
