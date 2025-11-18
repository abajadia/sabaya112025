import pgFormat from 'pg-format'

const ROLE_QUERY = `
  select
    id,
    code,
    name,
    description,
    badge_label,
    badge_tone,
    permissions,
    created_at,
    updated_at
  from admin_roles
  order by created_at asc
`

const TEAM_QUERY = `
  select
    id,
    auth_user_id,
    role_code,
    status,
    created_at,
    invited_at,
    updated_at
  from team_members
  order by created_at asc
`

const WALLPAPER_QUERY = `
  select
    id,
    image_url,
    label,
    is_current,
    created_at,
    updated_at
  from wallpapers
  order by created_at asc
`

const CORE_PERMISSION_MODULES = [
  { module: 'contacts', label: 'Contacts & soldes' },
  { module: 'warehouses', label: 'Dépôts' },
  { module: 'catalog', label: 'Catalogue produits & packs' },
  { module: 'inventory', label: 'Inventaire et mouvements' },
  { module: 'consignment', label: 'Consignation' },
  { module: 'pos', label: 'Point de vente & caisses' },
  { module: 'shopify', label: 'Synchronisation Shopify' },
  { module: 'purchases', label: 'Achats & budgets' },
  { module: 'invoices', label: 'Factures & encaissements' },
  { module: 'settings', label: 'Paramètres & préférences' },
  { module: 'admin', label: 'Administration des rôles' },
  { module: 'files', label: 'Fichiers & assets' },
]

const EXTRA_PERMISSION_DEFS = [
  { module: 'dashboard', action: 'access', description: 'Accès au tableau de bord' },
  { module: 'copilot', action: 'access', description: 'Accès à Sabaya Copilot' },
  { module: 'reports', action: 'access', description: 'Consulter les rapports avancés' },
  { module: 'pos_charifa', action: 'access', description: 'POS Charifa Beauty' },
  { module: 'pos_multi', action: 'access', description: 'POS autres dépôts' },
  { module: 'inventory_costs', action: 'access', description: 'Valorisation des stocks' },
  { module: 'inventory_kpis', action: 'access', description: 'KPI financiers inventaire' },
]

const DEFAULT_BASE_KEYS = ['contacts:read', 'warehouses:read', 'settings:read', 'files:read']

const LEGACY_PERMISSION_MAP = {
  catalog: ['catalog:read', 'catalog:write', 'contacts:write'],
  purchases: ['purchases:read', 'purchases:write'],
  finance: ['invoices:read', 'invoices:write', 'purchases:read', 'purchases:write'],
  reports: ['reports:access'],
  copilot: ['copilot:access'],
  homeDashboard: ['dashboard:access'],
  posCharifa: ['pos:read', 'pos:write', 'pos_charifa:access'],
  posOtherLocations: ['pos:read', 'pos:write', 'pos_multi:access'],
  inventoryOperations: [
    'inventory:read',
    'inventory:write',
    'consignment:read',
    'consignment:write',
    'warehouses:write',
    'shopify:read',
    'shopify:write',
  ],
  inventoryCosts: ['inventory:read', 'inventory_costs:access'],
  inventoryKpiCards: ['inventory:read', 'inventory_kpis:access'],
}

function buildPermissionDefinitions() {
  const definitions = new Map()

  for (const moduleDef of CORE_PERMISSION_MODULES) {
    for (const action of ['read', 'write']) {
      const key = `${moduleDef.module}:${action}`
      const description = `${moduleDef.label} (${action === 'read' ? 'lecture' : 'édition'})`
      definitions.set(key, {
        key,
        module: moduleDef.module,
        action,
        description,
      })
    }
  }

  for (const extra of EXTRA_PERMISSION_DEFS) {
    const key = `${extra.module}:${extra.action}`
    definitions.set(key, {
      key,
      module: extra.module,
      action: extra.action,
      description: extra.description,
    })
  }

  return definitions
}

function computePermissionKeysForRole(role, permissionKeys, { forceAll = false } = {}) {
  const keys = new Set(DEFAULT_BASE_KEYS)

  if (!role.permissions || typeof role.permissions !== 'object') {
    role.permissions = {}
  }

  for (const [legacyKey, enabled] of Object.entries(role.permissions)) {
    if (!enabled) continue
    const mappedKeys = LEGACY_PERMISSION_MAP[legacyKey]
    if (!mappedKeys || mappedKeys.length === 0) {
      continue
    }
    for (const key of mappedKeys) {
      if (permissionKeys.includes(key)) {
        keys.add(key)
      }
    }
  }

  if (forceAll) {
    permissionKeys.forEach((key) => keys.add(key))
  }

  return Array.from(keys)
}

export async function migrateAdmin({ source, target, dryRun }) {
  console.log('\n[admin] migration des rôles, permissions, équipes et préférences...')
  const [roleResult, teamResult, wallpaperResult] = await Promise.all([
    source.query(ROLE_QUERY),
    source.query(TEAM_QUERY),
    source.query(WALLPAPER_QUERY),
  ])

  const roles = roleResult.rows ?? []
  const teamMembers = teamResult.rows ?? []
  const wallpapers = wallpaperResult.rows ?? []

  console.log(`→ ${roles.length} rôles`)
  console.log(`→ ${teamMembers.length} membres d'équipe`)
  console.log(`→ ${wallpapers.length} fonds d'écran`)

  if (dryRun) {
    console.table(
      roles.map((role) => ({
        code: role.code,
        name: role.name,
        permissions: Object.keys(role.permissions ?? {}).length,
      }))
    )
    console.log('[admin] dry-run terminé : aucune écriture vers les nouvelles tables.')
    return
  }

  if (!target) {
    throw new Error('[admin] cible requise pour écrire les rôles et permissions.')
  }

  const permissionDefinitions = buildPermissionDefinitions()
  const allPermissionKeys = Array.from(permissionDefinitions.keys())

  const permissionValues = Array.from(permissionDefinitions.values()).map((def) => [
    def.module,
    def.action,
    def.description,
  ])

  const now = new Date()

  await target.query('begin')
  try {
    await target.query('delete from role_permissions_cache')
    await target.query('delete from role_permissions')
    await target.query('delete from user_roles')
    await target.query('delete from permission_audit_logs')
    await target.query('delete from permissions')
    await target.query('delete from roles')
    await target.query('delete from user_preferences')
    await target.query('delete from wallpapers')

    if (permissionValues.length > 0) {
      await target.query(
        pgFormat('insert into permissions (module, action, description) values %L', permissionValues)
      )
    }

    const { rows: permissionRows } = await target.query('select id, module, action from permissions')
    const permissionIdByKey = new Map(
      permissionRows.map((row) => [`${row.module}:${row.action}`, row.id])
    )

    const roleValues = roles.map((role) => [
      role.id,
      role.name,
      role.description ?? null,
      role.created_at ?? now,
      role.updated_at ?? now,
    ])

    if (roleValues.length > 0) {
      await target.query(
        pgFormat('insert into roles (id, name, description, created_at, updated_at) values %L', roleValues)
      )
    }

    const rolePermissions = []
    const rolePermissionsCache = []
    const roleCodeToId = new Map()

    for (const role of roles) {
      roleCodeToId.set(role.code, role.id)
      const forceAll = role.code === 'admin'
      const keys = computePermissionKeysForRole(role, allPermissionKeys, { forceAll })

      for (const key of keys) {
        const permissionId = permissionIdByKey.get(key)
        if (!permissionId) {
          continue
        }
        rolePermissions.push([role.id, permissionId, 'full'])
        rolePermissionsCache.push([role.id, key, true, now])
      }
    }

    if (rolePermissions.length > 0) {
      await target.query(
        pgFormat(
          'insert into role_permissions (role_id, permission_id, access_level) values %L',
          rolePermissions
        )
      )
    }

    if (rolePermissionsCache.length > 0) {
      await target.query(
        pgFormat(
          'insert into role_permissions_cache (role_id, permission_key, allowed, updated_at) values %L',
          rolePermissionsCache
        )
      )
    }

    const userRoleValues = []
    for (const member of teamMembers) {
      if (!member.auth_user_id) continue
      const roleId = roleCodeToId.get(member.role_code)
      if (!roleId) continue
      const assignedAt = member.invited_at ?? member.created_at ?? now
      userRoleValues.push([member.auth_user_id, roleId, assignedAt])
    }

    if (userRoleValues.length > 0) {
      await target.query(
        pgFormat('insert into user_roles (user_id, role_id, assigned_at) values %L', userRoleValues)
      )
    }

    const wallpaperValues = wallpapers.map((wallpaper) => [
      wallpaper.id,
      wallpaper.image_url,
      true,
      wallpaper.created_at ?? now,
      wallpaper.updated_at ?? wallpaper.created_at ?? now,
    ])

    if (wallpaperValues.length > 0) {
      await target.query(
        pgFormat(
          'insert into wallpapers (id, file_path, active, created_at, updated_at) values %L',
          wallpaperValues
        )
      )
    }

    const defaultWallpaperId =
      wallpapers.find((wallpaper) => wallpaper.is_current)?.id ?? wallpapers[0]?.id ?? null
    const preferenceValues = []

    if (defaultWallpaperId) {
      for (const member of teamMembers) {
        if (!member.auth_user_id) continue
        preferenceValues.push([
          member.auth_user_id,
          defaultWallpaperId,
          '{}',
          '{}',
          member.created_at ?? now,
          member.updated_at ?? member.created_at ?? now,
        ])
      }
    }

    if (preferenceValues.length > 0) {
      await target.query(
        pgFormat(
          'insert into user_preferences (user_id, wallpaper_id, filters, notifications, created_at, updated_at) values %L',
          preferenceValues
        )
      )
    }

    await target.query('commit')

    console.log('[admin] rôles migrés :', roleValues.length)
    console.log('[admin] permissions attribuées :', rolePermissions.length)
    console.log('[admin] user_roles insérés :', userRoleValues.length)
    console.log('[admin] wallpapers migrés :', wallpaperValues.length)
    console.log('[admin] user_preferences créés :', preferenceValues.length)
  } catch (error) {
    await target.query('rollback')
    throw error
  }
}
