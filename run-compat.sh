#!/bin/bash
sql=$(cat "Supabase 2/compat-views.sql")
curl -s -X POST \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  "$SUPABASE_URL/postgres/v1/query" \
  -d "{\"query\": \"$sql\"}"
