/**
 * Provisiona organizaciones Distribuidor vacías (sin talleres ni datos operativos).
 * El PIN se registra como password en Supabase Auth (bcrypt gestionado por Auth).
 *
 * Uso: npx tsx --env-file=.env.local scripts/provision-distributor-orgs.ts
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

type DistributorSeed = {
  orgName: string
  slug: string
  email: string
  displayName: string
  pin: string
}

const SEEDS: DistributorSeed[] = [
  {
    orgName: "RS Pinturas y Abrasivos",
    slug: "rs-pinturas-y-abrasivos",
    email: "rodrigo@yatu.com",
    displayName: "Rodrigo RS",
    pin: "123456",
  },
  {
    orgName: "Hersot",
    slug: "hersot",
    email: "sotelo@yatu.com",
    displayName: "Sotelo Hersot",
    pin: "123456",
  },
  {
    orgName: "Yatu China Demo",
    slug: "yatu-china-demo",
    email: "yatu@yatu.com",
    displayName: "Yatu Distribuidor",
    pin: "123456",
  },
]

function loadEnvLocal() {
  const fs = require("node:fs") as typeof import("node:fs")
  const path = require("node:path") as typeof import("node:path")
  const filePath = path.resolve(process.cwd(), ".env.local")
  if (!fs.existsSync(filePath)) return
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const eq = trimmed.indexOf("=")
    if (eq === -1) continue
    const key = trimmed.slice(0, eq)
    const value = trimmed.slice(eq + 1)
    if (!process.env[key]) process.env[key] = value
  }
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Falta la variable de entorno ${name}`)
  return value
}

async function findAuthUserIdByEmail(admin: SupabaseClient, email: string): Promise<string | null> {
  const normalized = email.trim().toLowerCase()
  let page = 1
  const perPage = 200

  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage })
    if (error) throw new Error(`No se pudo listar usuarios Auth: ${error.message}`)

    const match = data.users.find((u) => u.email?.toLowerCase() === normalized)
    if (match?.id) return match.id

    if (data.users.length < perPage) break
    page += 1
  }

  return null
}

async function columnExists(admin: SupabaseClient, table: string, column: string): Promise<boolean> {
  const { error } = await admin.from(table).select(column).limit(1)
  if (!error) return true
  if (/does not exist/i.test(error.message ?? "")) return false
  throw new Error(`Error al inspeccionar ${table}.${column}: ${error.message}`)
}

async function ensureOrganization(admin: SupabaseClient, seed: DistributorSeed) {
  const { data: existing, error: existingError } = await admin
    .from("organizations")
    .select("id, name, slug, is_active")
    .eq("slug", seed.slug)
    .maybeSingle()

  if (existingError) throw new Error(`Error al buscar organización ${seed.slug}: ${existingError.message}`)

  const hasContactEmail = await columnExists(admin, "organizations", "contact_email")

  if (existing?.id) {
    const patch: Record<string, unknown> = {
      name: seed.orgName,
      is_active: true,
    }
    if (hasContactEmail) patch.contact_email = seed.email

    const { error: updateError } = await admin.from("organizations").update(patch).eq("id", existing.id)

    if (updateError) {
      throw new Error(`No se pudo actualizar organización ${seed.slug}: ${updateError.message}`)
    }

    return { orgId: existing.id as string, created: false }
  }

  const insertRow: Record<string, unknown> = {
    name: seed.orgName,
    slug: seed.slug,
    is_active: true,
    settings: {},
  }
  if (hasContactEmail) insertRow.contact_email = seed.email

  const { data: created, error: createError } = await admin
    .from("organizations")
    .insert(insertRow)
    .select("id")
    .single()

  if (createError || !created?.id) {
    throw new Error(`No se pudo crear organización ${seed.slug}: ${createError?.message ?? "sin id"}`)
  }

  return { orgId: created.id as string, created: true }
}

async function removeOrphanProfilesByEmail(admin: SupabaseClient, email: string) {
  const normalized = email.trim().toLowerCase()
  const { data: rows, error } = await admin
    .from("profiles")
    .select("id, email, organization_id")
    .ilike("email", normalized)

  if (error) {
    throw new Error(`No se pudieron buscar perfiles huérfanos de ${email}: ${error.message}`)
  }

  let removed = 0
  for (const row of rows ?? []) {
    const { data: authUser, error: authError } = await admin.auth.admin.getUserById(row.id)
    const authMissing = Boolean(authError) || !authUser.user?.id

    if (!authMissing) continue

    const { error: deleteError } = await admin.from("profiles").delete().eq("id", row.id)
    if (deleteError) {
      throw new Error(
        `No se pudo eliminar perfil huérfano ${row.id} (${email}): ${deleteError.message}`
      )
    }
    removed += 1
    console.log(`  Limpieza: perfil huérfano eliminado id=${row.id} (sin fila en Auth)`)
  }

  return removed
}

async function purgeGhostAuthEmail(admin: SupabaseClient, email: string): Promise<boolean> {
  const { data, error } = await admin.rpc("purge_ghost_auth_email", { p_email: email })
  if (error) {
    if (/could not find the function|PGRST202|404/i.test(error.message ?? "")) {
      return false
    }
    throw new Error(`No se pudo purgar Auth fantasma de ${email}: ${error.message}`)
  }
  const deleted = Number((data as { deleted?: number } | null)?.deleted ?? 0)
  if (deleted > 0) {
    console.log(`  Limpieza: Auth fantasma purgado para ${email} (filas=${deleted})`)
  }
  return true
}

async function createAuthUser(
  admin: SupabaseClient,
  seed: DistributorSeed
): Promise<{ userId: string; authCreated: true }> {
  const { data, error } = await admin.auth.admin.createUser({
    email: seed.email,
    password: seed.pin,
    email_confirm: true,
    user_metadata: {
      display_name: seed.displayName,
      role: "DISTRIBUIDOR",
    },
    app_metadata: {
      provider: "email",
      providers: ["email"],
    },
  })

  if (error || !data.user?.id) {
    throw new Error(`No se pudo crear usuario Auth ${seed.email}: ${error?.message ?? "sin id"}`)
  }

  return { userId: data.user.id, authCreated: true }
}

async function ensureDistributorUser(admin: SupabaseClient, seed: DistributorSeed, orgId: string) {
  let userId = await findAuthUserIdByEmail(admin, seed.email)
  let authCreated = false

  // SQL manual suele dejar profiles sin auth.users; eso rompe createUser (error 500).
  await removeOrphanProfilesByEmail(admin, seed.email)

  if (!userId) {
    // Filas insertadas a mano en auth.users no salen en listUsers pero bloquean el email (23505).
    const purgeReady = await purgeGhostAuthEmail(admin, seed.email)

    try {
      const created = await createAuthUser(admin, seed)
      userId = created.userId
      authCreated = true
    } catch (firstError) {
      if (!purgeReady) {
        throw new Error(
          `${firstError instanceof Error ? firstError.message : String(firstError)}\n` +
            `  → Hay un usuario fantasma en auth.users para ${seed.email} invisible a la Admin API.\n` +
            `  → Ejecute en Supabase SQL Editor: scripts/sql/purge-yatu-ghost-auth.sql\n` +
            `  → Luego vuelva a correr este script.`
        )
      }

      // Reintento tras purga RPC (por si la fila apareció entre medias)
      await purgeGhostAuthEmail(admin, seed.email)
      const created = await createAuthUser(admin, seed)
      userId = created.userId
      authCreated = true
    }
  } else {
    const { error: updateAuthError } = await admin.auth.admin.updateUserById(userId, {
      password: seed.pin,
      email_confirm: true,
      user_metadata: {
        display_name: seed.displayName,
        role: "DISTRIBUIDOR",
      },
      app_metadata: {
        provider: "email",
        providers: ["email"],
      },
    })
    if (updateAuthError) {
      throw new Error(`No se pudo actualizar usuario Auth ${seed.email}: ${updateAuthError.message}`)
    }
  }

  const { data: profile, error: profileReadError } = await admin
    .from("profiles")
    .select("id, organization_id, role, is_active, workshop_id")
    .eq("id", userId)
    .maybeSingle()

  if (profileReadError) {
    throw new Error(`Error al leer perfil ${seed.email}: ${profileReadError.message}`)
  }

  if (!profile) {
    const { error: profileInsertError } = await admin.from("profiles").insert({
      id: userId,
      organization_id: orgId,
      workshop_id: null,
      role: "DISTRIBUIDOR",
      display_name: seed.displayName,
      email: seed.email,
      is_active: true,
    })

    if (profileInsertError) {
      if (authCreated) await admin.auth.admin.deleteUser(userId)
      throw new Error(`No se pudo crear perfil ${seed.email}: ${profileInsertError.message}`)
    }

    return { userId, profileCreated: true, profileUpdated: false, authCreated }
  }

  if (profile.organization_id !== orgId) {
    throw new Error(
      `El usuario ${seed.email} ya existe en otra organización (${profile.organization_id}). Revise manualmente.`
    )
  }

  const { error: profileUpdateError } = await admin
    .from("profiles")
    .update({
      role: "DISTRIBUIDOR",
      display_name: seed.displayName,
      email: seed.email,
      workshop_id: null,
      is_active: true,
    })
    .eq("id", userId)

  if (profileUpdateError) {
    throw new Error(`No se pudo actualizar perfil ${seed.email}: ${profileUpdateError.message}`)
  }

  return { userId, profileCreated: false, profileUpdated: true, authCreated }
}

async function verifyLogin(anon: SupabaseClient, seed: DistributorSeed) {
  const { data, error } = await anon.auth.signInWithPassword({
    email: seed.email,
    password: seed.pin,
  })

  if (error || !data.session?.access_token) {
    throw new Error(`Login de verificación falló para ${seed.email}: ${error?.message ?? "sin sesión"}`)
  }

  const { data: profile, error: profileError } = await anon
    .from("profiles")
    .select("id, role, organization_id, is_active, workshop_id")
    .eq("id", data.user.id)
    .maybeSingle()

  await anon.auth.signOut()

  if (profileError || !profile) {
    throw new Error(`Perfil no legible tras login para ${seed.email}: ${profileError?.message ?? "sin fila"}`)
  }

  if (profile.role !== "DISTRIBUIDOR" || profile.is_active !== true) {
    throw new Error(`Perfil inválido tras login para ${seed.email}`)
  }

  return profile
}

async function countOrgArtifacts(admin: SupabaseClient, orgId: string) {
  const workshops = await admin
    .from("workshops")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)

  const orders = await admin
    .from("job_orders")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)

  let inventoryItems = 0
  if (await columnExists(admin, "inventory_items", "organization_id")) {
    const inventory = await admin
      .from("inventory_items")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
    inventoryItems = inventory.count ?? 0
  }

  return {
    workshops: workshops.count ?? 0,
    jobOrders: orders.count ?? 0,
    inventoryItems,
  }
}

async function main() {
  loadEnvLocal()
  const url = requireEnv("NEXT_PUBLIC_SUPABASE_URL")
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY")
  const anonKey = requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY")

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
  const anon = createClient(url, anonKey, { auth: { persistSession: false } })

  console.log("Provisionando organizaciones Distribuidor vacías…\n")

  for (const seed of SEEDS) {
    console.log(`— ${seed.orgName} (${seed.email})`)

    const { orgId, created: orgCreated } = await ensureOrganization(admin, seed)
    const user = await ensureDistributorUser(admin, seed, orgId)
    const profile = await verifyLogin(anon, seed)
    const counts = await countOrgArtifacts(admin, orgId)

    console.log(`  Organización: ${orgCreated ? "creada" : "ya existía"} · id=${orgId}`)
    console.log(
      `  Usuario Auth: ${user.authCreated ? "creado" : "actualizado"} · id=${user.userId} · perfil ${user.profileCreated ? "creado" : "actualizado"}`
    )
    console.log(`  Login OK · rol=${profile.role} · org=${profile.organization_id}`)
    console.log(
      `  Inventario vacío: talleres=${counts.workshops}, OTs=${counts.jobOrders}, insumos=${counts.inventoryItems}\n`
    )
  }

  console.log("Listo. GoodVibbes (demo) no fue modificada por este script.")
}

main().catch((error) => {
  console.error("\nError:", error instanceof Error ? error.message : error)
  process.exit(1)
})
