import { serve } from "https://deno.land/std@0.192.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0"

const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY')
const SUPABASE_URL =
  Deno.env.get('SUPABASE_URL') ??
  Deno.env.get('LOCAL_SUPABASE_URL') ??
  Deno.env.get('SB_URL')
const SERVICE_ROLE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
  Deno.env.get('LOCAL_SUPABASE_SERVICE_ROLE_KEY') ??
  Deno.env.get('SB_SERVICE_ROLE_KEY')

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type ConversationEntry = {
  role?: 'user' | 'assistant'
  content?: string
}

type AssistantPayload = {
  question?: string
  history?: ConversationEntry[]
}

function summariseCategories(rows: Array<{ category?: string | null }>): string {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const key = (row.category ?? 'Non renseigné').trim() || 'Non renseigné'
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => `${name}: ${count}`)
    .join(', ')
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (!OPENAI_API_KEY) {
    return new Response(JSON.stringify({ error: 'Missing OPENAI_API_KEY secret' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return new Response(JSON.stringify({ error: 'Supabase environment not configured' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  let payload: AssistantPayload
  try {
    payload = await req.json()
  } catch (err) {
    console.error('Invalid JSON payload', err)
    return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const question = (payload.question ?? '').trim()
  if (!question) {
    return new Response(JSON.stringify({ error: 'Question manquante' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)

  const historyEntries = Array.isArray(payload.history) ? payload.history : []
  const sanitizedHistory = historyEntries
    .map((entry) => {
      const role = entry.role === 'assistant' ? 'assistant' : 'user'
      const content = typeof entry.content === 'string' ? entry.content.trim() : ''
      return { role, content }
    })
    .filter((entry): entry is { role: 'user' | 'assistant'; content: string } => Boolean(entry.content))
    .slice(-50)

  const [contactsRes, productsRes, packsRes] = await Promise.all([
    supabase.from('contacts').select('*').limit(500),
    supabase.from('products').select('*').limit(500),
    supabase.from('packs').select('*').limit(200),
  ])

  if (contactsRes.error) console.error('contacts summary error', contactsRes.error)
  if (productsRes.error) console.error('products summary error', productsRes.error)
  if (packsRes.error) console.error('packs summary error', packsRes.error)

  const contacts = contactsRes.data ?? []
  const products = productsRes.data ?? []
  const packs = packsRes.data ?? []

  const recentContacts = contacts
    .slice()
    .sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())
    .slice(0, 5)
    .map((c) => `${c.full_name} (${c.category ?? 'sans catégorie'}) – ${c.city ?? 'ville inconnue'}`)
    .join('\n')

  const recentProducts = products
    .slice()
    .sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())
    .slice(0, 5)
    .map((p) => `${p.name} – ${p.category ?? 'sans catégorie'} – ${p.price ?? 'prix ?'} MAD`)
    .join('\n')

  const totalPackValue = packs.reduce((sum, pack) => sum + Number(pack.price ?? 0), 0)
  const averagePackPrice = packs.length ? totalPackValue / packs.length : 0

  const packHighlights = packs
    .slice()
    .sort((a, b) => Number(b.price ?? 0) - Number(a.price ?? 0))
    .slice(0, 5)
    .map((pk) => `${pk.name} – ${Number(pk.price ?? 0).toFixed(2)} MAD`)
    .join('\n')

  const formatDate = (value?: string | null) => {
    if (!value) return 'date inconnue'
    try {
      return new Date(value).toLocaleDateString('fr-MA', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    } catch (err) {
      console.error('date format error', value, err)
      return value
    }
  }

  const formatDateTime = (value?: string | null) => {
    if (!value) return 'date inconnue'
    try {
      return new Date(value).toLocaleString('fr-MA', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    } catch (err) {
      console.error('datetime format error', value, err)
      return value
    }
  }

  const formatCurrency = (value?: number | string | null) => {
    const num = Number(value ?? 0)
    if (!Number.isFinite(num)) return 'montant inconnu'
    try {
      return new Intl.NumberFormat('fr-MA', {
        style: 'currency',
        currency: 'MAD',
        maximumFractionDigits: 2,
      }).format(num)
    } catch (err) {
      console.error('currency format error', value, err)
      return `${num.toFixed(2)} MAD`
    }
  }

  const productById = new Map<string, any>()
  for (const product of products) {
    if (product?.id) productById.set(String(product.id), product)
  }

  const productDetails = products
    .slice()
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'fr', { sensitivity: 'base' }))
    .slice(0, 120)
    .map((p) => {
      const created = formatDateTime(p.created_at)
      const barcode = p.barcode ? ` • Code-barres: ${p.barcode}` : ''
      const stockAlerts = p.stock_alerts ? ` • Alertes stock: ${JSON.stringify(p.stock_alerts)}` : ''
      const price = formatCurrency(p.price)
      const supplier = p.supplier ? ` • Fournisseur: ${p.supplier}` : ''
      const id = p.id ? ` • ID: ${p.id}` : ''
      const updated = p.updated_at ? ` • Mis à jour le ${formatDateTime(p.updated_at)}` : ''
      return `- ${p.name ?? 'Produit sans nom'} • ${p.category ?? 'sans catégorie'} • ${price}${supplier}${barcode}${stockAlerts}${id}${updated} • Ajouté le ${created}`
    })
    .join('\n')

  const contactDetails = contacts
    .slice()
    .sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())
    .slice(0, 200)
    .map((c) => {
      const created = formatDateTime(c.created_at)
      const city = c.city ? ` • ${c.city}` : ''
      const company = c.company ? ` • Société: ${c.company}` : ''
      const phone = c.phone ? ` • Tél: ${c.phone}` : ''
      const email = c.email ? ` • Email: ${c.email}` : ''
      const notes = c.notes ? ` • Notes: ${c.notes}` : ''
      const balance = c.initial_balance_mad ? ` • Solde initial: ${formatCurrency(c.initial_balance_mad)}` : ''
      const id = c.id ? ` • ID: ${c.id}` : ''
      return `- ${c.full_name ?? 'Contact sans nom'} • ${c.category ?? 'sans catégorie'}${company}${city}${phone}${email}${balance}${notes}${id} • Ajouté le ${created}`
    })
    .join('\n')

  const describePackItems = (pack: { items?: unknown }) => {
    if (!Array.isArray(pack.items)) return 'Composition inconnue'
    if (pack.items.length === 0) return 'Composition vide'
    return pack.items
      .map((raw) => {
        if (!raw || typeof raw !== 'object') return 'Élément non renseigné'
        const entry = raw as { productId?: string; quantity?: number }
        const product = entry.productId ? productById.get(String(entry.productId)) : null
        const productName = product?.name ?? `Produit ${entry.productId ?? '?'} inconnu`
        const qty = Number(entry.quantity ?? 0) || 0
        return `${qty || '1'} x ${productName}`
      })
      .join(', ')
  }

  const packDetails = packs
    .slice()
    .sort((a, b) => new Date(b.updated_at ?? b.created_at ?? 0).getTime() - new Date(a.updated_at ?? a.created_at ?? 0).getTime())
    .slice(0, 120)
    .map((pk) => {
      const updated = pk.updated_at
        ? `Mis à jour le ${formatDateTime(pk.updated_at)}`
        : `Créé le ${formatDateTime(pk.created_at)}`
      const price = formatCurrency(pk.price)
      const items = Array.isArray(pk.items) ? pk.items.length : 0
      const itemInfo = items ? ` • ${items} article${items > 1 ? 's' : ''}` : ' • Aucun article'
      const composition = describePackItems(pk)
      const id = pk.id ? ` • ID: ${pk.id}` : ''
      const created = pk.created_at ? ` • Créé le ${formatDateTime(pk.created_at)}` : ''
      return `- ${pk.name ?? 'Pack sans nom'} • ${price}${itemInfo}${id}${created} • ${updated} • Composition: ${composition}`
    })
    .join('\n')

  const contextBlocks = [
    `RÉSUMÉ PRODUITS\nTotal produits: ${products.length}\nCatégories majeures: ${summariseCategories(products)}\nDerniers ajouts:\n${recentProducts || 'Aucun produit récent.'}`,
    `DÉTAILS PRODUITS\n${productDetails || 'Aucun produit disponible.'}`,
    `RÉSUMÉ CONTACTS\nTotal contacts: ${contacts.length}\nCatégories principales: ${summariseCategories(contacts)}\nDerniers contacts:\n${recentContacts || 'Aucun contact récent.'}`,
    `DÉTAILS CONTACTS\n${contactDetails || 'Aucun contact enregistré.'}`,
    `RÉSUMÉ PACKS\nTotal packs: ${packs.length}\nPrix moyen: ${averagePackPrice.toFixed(2)} MAD\nPacks les plus chers:\n${packHighlights || 'Aucun pack enregistré.'}`,
    `DÉTAILS PACKS\n${packDetails || 'Aucun pack enregistré.'}`,
  ]

  const systemPrompt = `Tu es Sabaya Copilot, un assistant analytique pour l'équipe Sabaya.
Tu dois répondre en français, de manière concise, en citant uniquement les chiffres pertinents et en restant fidèle à la question posée.
Les messages précédents (conversation) te donnent le contexte des échanges. Réfère-toi à ces messages pour répondre à des questions portant sur l'historique de la discussion.
Les sections intitulées « DÉTAILS … » contiennent les listes exhaustives (produits, contacts, packs). Utilise-les pour trouver des éléments précis ou des dates demandées. N'ignore pas ces données.
Ne délivre jamais de résumé global si l'utilisateur ne le demande pas clairement. Pour un simple salut ou une demande vague, réponds brièvement sans proposer de synthèse automatique.
Base-toi uniquement sur le contexte fourni. Si une information manque, indique que tu ne disposes pas de cette donnée.
Propose des analyses ou idées d'action uniquement lorsque la question le suggère explicitement.`

  const userMessage = `Question: ${question}\n\nContexte disponible:\n${contextBlocks.join('\n\n')}`

  const historyMessages = sanitizedHistory.map((entry) => ({
    role: entry.role,
    content: entry.content,
  }))

  const conversationSummary = historyMessages
    .map((entry) => `${entry.role === 'user' ? 'Utilisateur' : 'Assistant'}: ${entry.content}`)
    .join('\n')

  const extendedUserMessage = `Conversation précédente:\n${conversationSummary || 'Aucun échange antérieur.'}\n\n${userMessage}`

  const responseMessages = [
    {
      role: 'system',
      content: [{ type: 'input_text', text: systemPrompt }],
    },
    ...historyMessages.map((entry) => ({
      role: entry.role,
      content: [
        {
          type: entry.role === 'assistant' ? 'output_text' : 'input_text',
          text: entry.content,
        },
      ],
    })),
    {
      role: 'user',
      content: [{ type: 'input_text', text: extendedUserMessage }],
    },
  ]

  const responsesRequest = {
    model: 'gpt-5',
    input: responseMessages,
  }

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify(responsesRequest),
  })

  if (!response.ok) {
    const errorText = await response.text()
    console.error('OpenAI error', response.status, errorText)
    return new Response(JSON.stringify({ error: 'OpenAI API error', details: errorText }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const result = (await response.json()) as any

  const outputs = Array.isArray(result?.output) ? result.output : []
  const answerParts: string[] = []

  for (const item of outputs) {
    if (!item || typeof item !== 'object') continue
    if (item.type !== 'message') continue
    if (!Array.isArray(item.content)) continue

    for (const chunk of item.content) {
      if (!chunk || typeof chunk !== 'object') continue
      if (chunk.type === 'output_text' && typeof chunk.text === 'string') {
        answerParts.push(chunk.text)
      }
    }
  }

  const answer = answerParts.join('').trim() || 'Je n’ai pas pu générer de réponse.'

  return new Response(JSON.stringify({ answer }), {
    status: 200,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
})
