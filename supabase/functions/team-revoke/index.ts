import { serve } from "https://deno.land/std@0.192.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const SUPABASE_URL =
  Deno.env.get("SUPABASE_URL") ??
  Deno.env.get("LOCAL_SUPABASE_URL") ??
  Deno.env.get("VITE_SUPABASE_URL") ??
  Deno.env.get("SB_URL") ??
  ""

const SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
  Deno.env.get("LOCAL_SUPABASE_SERVICE_ROLE_KEY") ??
  Deno.env.get("SB_SERVICE_ROLE_KEY") ??
  ""

type RevokePayload = {
  teamMemberId?: string
  email?: string
}

type TeamMemberRow = {
  id: string
  email: string
  auth_user_id: string | null
  status: "invited" | "active" | "suspended"
}

function normaliseEmail(value?: string | null): string | null {
  if (!value) return null
  const email = value.trim().toLowerCase()
  return email.length ? email : null
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.error("Supabase service credentials are missing")
    return new Response(JSON.stringify({ error: "Supabase configuration missing" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  let payload: RevokePayload
  try {
    payload = await req.json()
  } catch (error) {
    console.error("Invalid JSON payload", error)
    return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  const teamMemberId = typeof payload.teamMemberId === "string" ? payload.teamMemberId.trim() : ""
  const email = normaliseEmail(payload.email)

  if (!teamMemberId && !email) {
    return new Response(JSON.stringify({ error: "Missing teamMemberId or email" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  let query = supabase
    .from("team_members")
    .select("id,email,auth_user_id,status")
    .limit(1)

  if (teamMemberId) {
    query = query.eq("id", teamMemberId)
  } else if (email) {
    query = query.ilike("email", email)
  }

  const { data, error: fetchError } = await query.single<TeamMemberRow>()
  if (fetchError) {
    console.error("Unable to fetch team member", fetchError)
    return new Response(JSON.stringify({ error: "Team member introuvable." }), {
      status: fetchError.code === "PGRST116" ? 404 : 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  const member = data
  if (!member) {
    return new Response(JSON.stringify({ error: "Team member introuvable." }), {
      status: 404,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  if (member.status !== "invited") {
    return new Response(
      JSON.stringify({
        error: "Impossible de supprimer un compte actif. Révoquez-le depuis la console Supabase.",
      }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    )
  }

  let deleteWarning: string | null = null
  if (member.auth_user_id) {
    const { error: deleteError } = await supabase.auth.admin.deleteUser(member.auth_user_id)
    if (deleteError) {
      console.error("Failed to delete auth user", deleteError)
      deleteWarning = "Invitation supprimée mais impossible de retirer le compte Auth automatiquement."
    }
  } else if (email) {
    const { data: listData, error: listError } = await supabase.auth.admin.listUsers({
      page: 1,
      perPage: 1,
      email,
    })
    if (!listError && listData?.users?.length) {
      const userId = listData.users[0].id
      const { error: deleteError } = await supabase.auth.admin.deleteUser(userId)
      if (deleteError) {
        console.error("Failed to delete auth user (found via email)", deleteError)
        deleteWarning = "Invitation supprimée mais impossible de retirer le compte Auth automatiquement."
      }
    }
  }

  const { error: deleteMemberError } = await supabase.from("team_members").delete().eq("id", member.id)
  if (deleteMemberError) {
    console.error("Failed to delete team_members row", deleteMemberError)
    return new Response(JSON.stringify({ error: "Suppression de l'invitation impossible." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  const message =
    deleteWarning ??
    `Invitation pour ${member.email} supprimée. L'utilisateur devra recevoir un nouveau lien pour rejoindre Sabaya.`

  return new Response(JSON.stringify({ success: true, message, warning: deleteWarning }), {
    status: deleteWarning ? 202 : 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })
})

