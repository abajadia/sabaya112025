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

const DEFAULT_REDIRECT =
  Deno.env.get("AUTH_INVITE_REDIRECT") ??
  Deno.env.get("SITE_URL") ??
  "http://127.0.0.1:3000/login"

type InvitePayload = {
  email?: string
  roleCode?: string
  role_code?: string
  fullName?: string
  full_name?: string
  redirectTo?: string
  redirect_to?: string
}

type TeamMemberStatus = "invited" | "active" | "suspended"

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function normalizeEmail(value?: string | null): string | null {
  if (!value) return null
  const email = value.trim().toLowerCase()
  return EMAIL_REGEX.test(email) ? email : null
}

function normalizeRoleCode(payload: InvitePayload): string | null {
  const code = (payload.roleCode ?? payload.role_code ?? "").trim()
  return code ? code : null
}

function normalizeFullName(payload: InvitePayload): string | null {
  const name = (payload.fullName ?? payload.full_name ?? "").trim()
  return name ? name : null
}

function normalizeRedirect(payload: InvitePayload): string {
  const candidate = (payload.redirectTo ?? payload.redirect_to ?? "").trim()
  if (!candidate) return DEFAULT_REDIRECT
  try {
    const url = new URL(candidate)
    return url.toString()
  } catch {
    return DEFAULT_REDIRECT
  }
}

function deriveStatus(user: any | null): TeamMemberStatus {
  if (!user) return "invited"
  if (user.banned_until) return "suspended"
  if (user.last_sign_in_at || user.email_confirmed_at) return "active"
  return "invited"
}

async function syncTeamMember(
  client: ReturnType<typeof createClient>,
  params: {
    email: string
    roleCode: string
    fullName: string | null
    user: any | null
    invitationSent: boolean
  },
) {
  const { email, roleCode, fullName, user, invitationSent } = params
  const status = deriveStatus(user)
  const nowIso = new Date().toISOString()

  const payload: Record<string, unknown> = {
    email,
    role_code: roleCode,
    status,
    invited_at: user?.invited_at ?? user?.created_at ?? nowIso,
    last_sign_in_at: user?.last_sign_in_at ?? null,
    full_name: fullName ?? user?.user_metadata?.full_name ?? null,
  }

  if (user?.id) payload.auth_user_id = user.id
  if (invitationSent && !user?.invited_at) payload.invited_at = nowIso

  const { error } = await client.from("team_members").upsert(payload, {
    onConflict: "email",
  })

  if (error) {
    throw new Error(`team_members upsert failed: ${error.message}`)
  }

  return status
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
    return new Response(
      JSON.stringify({ error: "Supabase server configuration missing" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    )
  }

  let payload: InvitePayload
  try {
    payload = await req.json()
  } catch (error) {
    console.error("Invalid JSON payload", error)
    return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  const email = normalizeEmail(payload.email)
  const roleCode = normalizeRoleCode(payload)
  const fullName = normalizeFullName(payload)
  const redirectTo = normalizeRedirect(payload)

  if (!email) {
    return new Response(JSON.stringify({ error: "Adresse e-mail invalide" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  if (!roleCode) {
    return new Response(JSON.stringify({ error: "Code de rôle manquant" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  let invitedUser: any | null = null
  let invitationSent = false
  let inviteErrorMessage: string | null = null

  try {
    const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: {
        role_code: roleCode,
        ...(fullName ? { full_name: fullName } : {}),
      },
    })

    if (error) {
      inviteErrorMessage = error.message
      console.warn("inviteUserByEmail failed", error)
    } else {
      invitedUser = data?.user ?? null
      invitationSent = true
    }
  } catch (error) {
    console.error("Unexpected invite failure", error)
    inviteErrorMessage = (error as Error).message
  }

  if (!invitationSent) {
    // Try to retrieve the existing user (already invited/registered)
    const { data: listData, error: listError } = await adminClient.auth.admin.listUsers({
      page: 1,
      perPage: 1,
      email,
    })
    if (listError) {
      console.error("listUsers failed", listError)
    } else if (listData?.users?.length) {
      invitedUser = listData.users[0]
    }
  }

  try {
    const status = await syncTeamMember(adminClient, {
      email,
      roleCode,
      fullName,
      user: invitedUser,
      invitationSent,
    })

    const message = invitationSent
      ? `Invitation envoyée à ${email}.`
      : `Aucune invitation envoyée (compte existant). Synchronisation effectuée.`

    return new Response(
      JSON.stringify({
        success: true,
        invitationSent,
        status,
        message,
        inviteError: invitationSent ? null : inviteErrorMessage,
      }),
      {
        status: invitationSent ? 200 : 202,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    )
  } catch (error) {
    console.error("team_members sync failed", error)
    return new Response(
      JSON.stringify({
        success: false,
        error: "TEAM_SYNC_FAILED",
        message: (error as Error).message ?? "Synchronisation impossible.",
        inviteError: inviteErrorMessage,
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    )
  }
})

