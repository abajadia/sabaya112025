#!/bin/bash

# Script pour initialiser les tables de ventes dans Supabase
# Usage: ./scripts/init-sales.sh

set -e

echo "🔄 Initialisation des tables de ventes..."

# Vérifier que le fichier SQL existe
if [ ! -f "supabase/sales.sql" ]; then
  echo "❌ Erreur: Le fichier supabase/sales.sql n'existe pas"
  exit 1
fi

# Vérifier si DATABASE_URL est définie
if [ -z "$DATABASE_URL" ]; then
  echo "⚠️  DATABASE_URL n'est pas définie"
  echo ""
  echo "Option 1: Définir DATABASE_URL"
  echo "  export DATABASE_URL='postgresql://postgres:[PASSWORD]@[HOST]:[PORT]/postgres'"
  echo ""
  echo "Option 2: Utiliser Supabase Dashboard"
  echo "  1. Allez sur https://supabase.com/dashboard"
  echo "  2. Sélectionnez votre projet"
  echo "  3. Allez dans SQL Editor"
  echo "  4. Copiez-collez le contenu de supabase/sales.sql"
  echo "  5. Exécutez"
  echo ""
  exit 1
fi

# Exécuter avec psql si disponible
if command -v psql &> /dev/null; then
  echo "✓ psql trouvé, exécution du script..."
  psql "$DATABASE_URL" < supabase/sales.sql
  echo "✅ Tables de ventes créées avec succès!"
elif command -v npx &> /dev/null; then
  echo "✓ npx trouvé, tentative avec Supabase CLI..."
  npx supabase db execute supabase/sales.sql
  echo "✅ Tables de ventes créées avec succès!"
else
  echo "❌ Ni psql ni npx trouvés"
  echo "Veuillez exécuter le script manuellement via Supabase Dashboard"
  exit 1
fi
