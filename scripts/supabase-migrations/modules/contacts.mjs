import { format as utilFormat } from 'node:util'
import pgFormat from 'pg-format'

const CONTACTS_QUERY = `
  select
    id,
    display_name,
    coalesce(type, 'client') as type,
    company_name,
    phone,
    email,
    role_title,
    ice,
    city,
    address,
    note,
    solde_initial,
    coalesce(solde_initial_is_credit, true) as solde_initial_is_credit,
    created_at,
    updated_at
  from contacts
  order by created_at asc
`

const CONTACTS_COUNT = 'select count(*)::int as total from contacts'

const CONTACT_INSERT = `
  insert into contacts (
    id, display_name, type, company_name, phone, email, role_title, ice,
    city, address, note, solde_initial, solde_initial_is_credit,
    created_at, updated_at
  ) values %L
  on conflict (id) do update set
    display_name = excluded.display_name,
    type = excluded.type,
    company_name = excluded.company_name,
    phone = excluded.phone,
    email = excluded.email,
    role_title = excluded.role_title,
    ice = excluded.ice,
    city = excluded.city,
    address = excluded.address,
    note = excluded.note,
    solde_initial = excluded.solde_initial,
    solde_initial_is_credit = excluded.solde_initial_is_credit,
    updated_at = excluded.updated_at;
`

const BALANCE_INSERT = `
  insert into contact_balances (
    contact_id, balance_type, amount, currency, created_at, updated_at
  ) values %L
  on conflict (contact_id, balance_type) do update set
    amount = excluded.amount,
    currency = excluded.currency,
    updated_at = excluded.updated_at;
`

const BATCH_SIZE = 200

function chunk(array, size) {
  const result = []
  for (let i = 0; i < array.length; i += size) {
    result.push(array.slice(i, i + size))
  }
  return result
}

export async function migrateContacts({ source, target, dryRun }) {
  console.log('\n[contacts] lecture du legacy...')
  const { rows: [{ total = 0 } = {}] } = await source.query(CONTACTS_COUNT)
  console.log(utilFormat('→ %s contacts à migrer', total))

  const { rows } = await source.query(CONTACTS_QUERY)
  if (rows.length === 0) {
    console.log('[contacts] aucun contact à migrer')
    return
  }

  console.table(rows.slice(0, 5))

  if (dryRun) {
    console.log('[contacts] dry-run terminé : aperçu affiché, aucune écriture.')
    return
  }

  if (!target) {
    throw new Error('Target database connection is required to migrer les contacts.')
  }

  for (const batch of chunk(rows, BATCH_SIZE)) {
    const contactValues = batch.map((row) => [
      row.id,
      row.display_name,
      row.type,
      row.company_name ?? null,
      row.phone ?? null,
      row.email ?? null,
      row.role_title ?? null,
      row.ice ?? null,
      row.city ?? null,
      row.address ?? null,
      row.note ?? null,
      row.solde_initial ?? 0,
      row.solde_initial_is_credit ?? true,
      row.created_at ?? new Date(),
      row.updated_at ?? new Date(),
    ])

    const balanceValues = batch.map((row) => {
      const amount = Number(row.solde_initial ?? 0)
      const signedAmount = row.solde_initial_is_credit ? amount : -amount
      return [row.id, 'initial', signedAmount, 'MAD', row.created_at ?? new Date(), row.updated_at ?? new Date()]
    })

    await target.query('begin')
    try {
      await target.query(pgFormat(CONTACT_INSERT, contactValues))
      await target.query(pgFormat(BALANCE_INSERT, balanceValues))
      await target.query('commit')
    } catch (error) {
      await target.query('rollback')
      throw error
    }
  }

  console.log('[contacts] migration terminée ✅')
}
