import { compressEvidenceImage } from "@/lib/compress-evidence-image"
import type { EvidenceSlotType, EvidenceStateMap } from "@/lib/evidence-types"
import {
  createEmptyEvidenceSlot,
  createEmptyPieceEvidence,
  normalizeEvidenceSlot,
  normalizePieceEvidence,
} from "@/lib/evidence-types"
import { resolveProfileOrganizationId } from "@/lib/work-orders-store"
import { isProfileUuid } from "@/lib/job-order-payload"
import { supabase } from "@/lib/supabase"

export const EVIDENCE_BUCKET = "job-evidence"

const SIGNED_URL_TTL_SEC = 60 * 60

function normalizePieceLabel(label: string): string {
  return label.trim().toLowerCase()
}

function safeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80)
}

export async function resolveEvidenceOrganizationId(
  userId: string | undefined,
  hintedOrgId: string,
  orderOrgId?: string
): Promise<string> {
  if (orderOrgId && isProfileUuid(orderOrgId)) return orderOrgId
  if (userId && isProfileUuid(userId)) {
    return resolveProfileOrganizationId(userId, hintedOrgId)
  }
  return hintedOrgId
}

export function buildEvidenceStoragePath(input: {
  organizationId: string
  workshopId: string
  jobOrderId: string
  pieceId: string
  slot: EvidenceSlotType
}): string {
  const safePiece = input.pieceId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80)
  return `${input.organizationId}/${input.workshopId}/${input.jobOrderId}/${input.slot}-${safePiece}.webp`
}

export function assertWebpStoragePath(path: string): void {
  if (!path.toLowerCase().endsWith(".webp")) {
    throw new Error("La ruta de evidencia debe terminar en .webp")
  }
}

export async function uploadEvidenceImage(
  file: File,
  storagePath: string
): Promise<{ storagePath: string; previewUrl: string; fileSizeBytes: number }> {
  assertWebpStoragePath(storagePath)

  const webpFile = await compressEvidenceImage(file)
  if (!webpFile.name.toLowerCase().endsWith(".webp")) {
    throw new Error("El archivo optimizado debe tener extensión .webp")
  }

  const { error: uploadError } = await supabase.storage.from(EVIDENCE_BUCKET).upload(storagePath, webpFile, {
    contentType: "image/webp",
    upsert: true,
    cacheControl: "31536000",
  })

  if (uploadError) throw uploadError

  const previewUrl = await createEvidenceSignedUrl(storagePath)
  return {
    storagePath,
    previewUrl,
    fileSizeBytes: webpFile.size,
  }
}

export async function createEvidenceSignedUrl(storagePath: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(EVIDENCE_BUCKET)
    .createSignedUrl(storagePath, SIGNED_URL_TTL_SEC)

  if (error || !data?.signedUrl) {
    throw error ?? new Error("No se pudo generar la URL de previsualización.")
  }

  return data.signedUrl
}

export async function hydrateEvidencePreviewUrls(evidence: EvidenceStateMap): Promise<EvidenceStateMap> {
  const next: EvidenceStateMap = { ...evidence }

  await Promise.all(
    Object.entries(next).map(async ([pieceId, piece]) => {
      const slots = ["before", "after"] as const
      const updated = { ...piece }

      for (const slot of slots) {
        const current = normalizeEvidenceSlot(piece[slot])
        if (current.storagePath && !current.previewUrl) {
          try {
            const previewUrl = await createEvidenceSignedUrl(current.storagePath)
            updated[slot] = { ...current, previewUrl, error: null }
          } catch (e) {
            updated[slot] = {
              ...current,
              error: e instanceof Error ? e.message : "No se pudo cargar la vista previa.",
            }
          }
        }
      }

      next[pieceId] = updated
    })
  )

  return next
}

export type JobOrderEvidenceRecord = {
  id: string
  piece_label: string
  evidence_type: EvidenceSlotType
  storage_path: string
}

export async function fetchJobOrderEvidence(
  organizationId: string,
  jobOrderId: string,
  options?: { userId?: string }
): Promise<JobOrderEvidenceRecord[]> {
  const { data, error } = await supabase
    .from("job_order_evidence")
    .select("id, piece_label, evidence_type, storage_path")
    .eq("job_order_id", jobOrderId)
    .order("piece_label")
    .order("evidence_type")

  if (error) throw error
  void organizationId
  void options
  return (data ?? []) as JobOrderEvidenceRecord[]
}

export async function fetchEvidenceFromStorageFolder(
  organizationId: string,
  workshopId: string,
  jobOrderId: string,
  pieces: Array<{ id: string; label: string }>,
  options?: { userId?: string; orderOrgId?: string }
): Promise<EvidenceStateMap> {
  const orgCandidates = uniqueOrgIds(
    options?.orderOrgId,
    organizationId,
    options?.userId ? await resolveProfileOrganizationId(options.userId, organizationId) : undefined
  )

  for (const orgId of orgCandidates) {
    const folder = `${orgId}/${workshopId}/${jobOrderId}`
    const { data, error } = await supabase.storage.from(EVIDENCE_BUCKET).list(folder, {
      limit: 100,
      sortBy: { column: "name", order: "asc" },
    })

    if (error || !data?.length) continue

    const state = mapStorageFilesToPieces(folder, data, pieces)
    const hasPaths = Object.values(state).some(
      (p) => normalizeEvidenceSlot(p.before).storagePath || normalizeEvidenceSlot(p.after).storagePath
    )
    if (!hasPaths) continue

    return state
  }

  return {}
}

function uniqueOrgIds(...ids: Array<string | undefined | null>): string[] {
  const out: string[] = []
  for (const id of ids) {
    if (id && isProfileUuid(id) && !out.includes(id)) out.push(id)
  }
  return out
}

function assignSlotIfEmpty(
  state: EvidenceStateMap,
  pieceId: string,
  slot: EvidenceSlotType,
  storagePath: string
): void {
  if (!state[pieceId]) state[pieceId] = createEmptyPieceEvidence()
  if (!state[pieceId][slot].storagePath) {
    state[pieceId][slot] = { storagePath, previewUrl: null, error: null }
  }
}

function assignUnmappedPathsByPieceOrder(
  state: EvidenceStateMap,
  pieces: Array<{ id: string; label: string }>,
  beforePaths: string[],
  afterPaths: string[]
): void {
  const used = new Set<string>()
  for (const piece of pieces) {
    const current = normalizePieceEvidence(state[piece.id])
    if (current.before.storagePath) used.add(current.before.storagePath)
    if (current.after.storagePath) used.add(current.after.storagePath)
  }

  const pendingBefore = beforePaths.filter((path) => !used.has(path))
  const pendingAfter = afterPaths.filter((path) => !used.has(path))

  let beforeIdx = 0
  let afterIdx = 0
  for (const piece of pieces) {
    const current = normalizePieceEvidence(state[piece.id])
    if (!current.before.storagePath && beforeIdx < pendingBefore.length) {
      assignSlotIfEmpty(state, piece.id, "before", pendingBefore[beforeIdx++])
    }
    if (!current.after.storagePath && afterIdx < pendingAfter.length) {
      assignSlotIfEmpty(state, piece.id, "after", pendingAfter[afterIdx++])
    }
  }
}

/** Reasigna rutas huérfanas (claves storage-*) a las piezas actuales en orden estable. */
function coalesceEvidenceOntoPieces(
  state: EvidenceStateMap,
  pieces: Array<{ id: string; label: string }>
): EvidenceStateMap {
  const result: EvidenceStateMap = {}
  for (const piece of pieces) {
    result[piece.id] = normalizePieceEvidence(state[piece.id])
  }

  const orphanBefore: string[] = []
  const orphanAfter: string[] = []
  const used = new Set<string>()

  for (const piece of pieces) {
    const current = normalizePieceEvidence(result[piece.id])
    if (current.before.storagePath) used.add(current.before.storagePath)
    if (current.after.storagePath) used.add(current.after.storagePath)
  }

  for (const [key, value] of Object.entries(state)) {
    const normalized = normalizePieceEvidence(value)
    const isCurrentPiece = pieces.some((p) => p.id === key)
    const paths: Array<[EvidenceSlotType, string | null]> = [
      ["before", normalized.before.storagePath],
      ["after", normalized.after.storagePath],
    ]
    for (const [slot, path] of paths) {
      if (!path || used.has(path)) continue
      if (isCurrentPiece) continue
      used.add(path)
      if (slot === "before") orphanBefore.push(path)
      else orphanAfter.push(path)
    }
  }

  assignUnmappedPathsByPieceOrder(result, pieces, orphanBefore, orphanAfter)
  return result
}

function mapStorageFilesToPieces(
  folder: string,
  files: Array<{ name?: string | null }>,
  pieces: Array<{ id: string; label: string }>
): EvidenceStateMap {
  const state: EvidenceStateMap = {}
  for (const piece of pieces) {
    state[piece.id] = createEmptyPieceEvidence()
  }

  const webpFiles = files.filter((f) => (f.name ?? "").toLowerCase().endsWith(".webp"))
  if (webpFiles.length === 0) return state

  const pendingBefore: string[] = []
  const pendingAfter: string[] = []

  for (const file of webpFiles) {
    const name = file.name ?? ""
    const match = name.match(/^(before|after)-(.+)\.webp$/i)
    if (!match) continue
    const slot = match[1].toLowerCase() as EvidenceSlotType
    const pieceKey = match[2]
    const storagePath = `${folder}/${name}`

    if (pieces.length === 1) {
      assignSlotIfEmpty(state, pieces[0].id, slot, storagePath)
      continue
    }

    const piece =
      pieces.find((p) => safeId(p.id) === pieceKey) ??
      pieces.find((p) => p.id === pieceKey) ??
      pieces.find((p) => normalizePieceLabel(p.label) === normalizePieceLabel(pieceKey.replace(/_/g, " ")))

    if (piece) {
      assignSlotIfEmpty(state, piece.id, slot, storagePath)
    } else if (slot === "before") {
      pendingBefore.push(storagePath)
    } else {
      pendingAfter.push(storagePath)
    }
  }

  assignUnmappedPathsByPieceOrder(state, pieces, pendingBefore, pendingAfter)
  return coalesceEvidenceOntoPieces(state, pieces)
}

export function remapDraftEvidenceToPieces(
  raw: EvidenceStateMap,
  pieces: Array<{ id: string; label: string }>,
  draftPieces?: Array<{ label: string }>
): EvidenceStateMap {
  const out: EvidenceStateMap = {}
  for (const piece of pieces) {
    out[piece.id] = createEmptyPieceEvidence()
  }

  const entries = Object.entries(raw)
  if (entries.length === 0) return out

  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index]
    const draftLabel = draftPieces?.[index]?.label
    const labelMatch = draftLabel
      ? pieces.find((p) => normalizePieceLabel(p.label) === normalizePieceLabel(draftLabel))
      : undefined
    const target = labelMatch ?? piece
    const legacyKey = entries[index]?.[0]
    if (!legacyKey) continue
    const incoming = normalizePieceEvidence(raw[legacyKey])
    const current = normalizePieceEvidence(out[target.id])
    out[target.id] = {
      before: incoming.before.storagePath && !current.before.storagePath ? incoming.before : current.before,
      after: incoming.after.storagePath && !current.after.storagePath ? incoming.after : current.after,
    }
  }

  for (const [legacyId, value] of entries) {
    const direct = pieces.find((p) => p.id === legacyId)
    if (!direct) continue
    const incoming = normalizePieceEvidence(value)
    const current = normalizePieceEvidence(out[direct.id])
    out[direct.id] = {
      before: incoming.before.storagePath && !current.before.storagePath ? incoming.before : current.before,
      after: incoming.after.storagePath && !current.after.storagePath ? incoming.after : current.after,
    }
  }

  return coalesceEvidenceOntoPieces(out, pieces)
}

export function mergeEvidenceForPieces(
  target: EvidenceStateMap,
  incoming: EvidenceStateMap,
  pieces: Array<{ id: string; label: string }>
): EvidenceStateMap {
  const merged: EvidenceStateMap = { ...target }
  for (const piece of pieces) {
    const current = normalizePieceEvidence(merged[piece.id])
    const next = normalizePieceEvidence(incoming[piece.id])
    merged[piece.id] = {
      before:
        next.before.storagePath && !current.before.uploading ? next.before : current.before,
      after: next.after.storagePath && !current.after.uploading ? next.after : current.after,
    }
  }

  for (const [pieceId, pieceState] of Object.entries(incoming)) {
    if (pieces.some((p) => p.id === pieceId)) continue
    const before = normalizeEvidenceSlot(pieceState.before)
    const after = normalizeEvidenceSlot(pieceState.after)
    if (!before.storagePath && !after.storagePath) continue

    const labelGuess = pieceId.replace(/^storage-/, "").replace(/_/g, " ")
    const match =
      pieces.find((p) => normalizePieceLabel(p.label) === normalizePieceLabel(labelGuess)) ??
      pieces.find((p) => safeId(p.id) === pieceId.replace(/^storage-/, ""))

    if (!match) continue
    const current = normalizePieceEvidence(merged[match.id])
    merged[match.id] = {
      before: before.storagePath && !current.before.storagePath ? before : current.before,
      after: after.storagePath && !current.after.storagePath ? after : current.after,
    }
  }

  return coalesceEvidenceOntoPieces(merged, pieces)
}

export async function loadJobOrderEvidenceState(input: {
  organizationId: string
  workshopId: string
  jobOrderId: string
  pieces: Array<{ id: string; label: string }>
  userId?: string
  orderOrgId?: string
  draftEvidence?: EvidenceStateMap
}): Promise<EvidenceStateMap> {
  const orderOrgId = input.orderOrgId ?? input.organizationId
  const records = await fetchJobOrderEvidence(orderOrgId, input.jobOrderId, {
    userId: input.userId,
  })

  let state = await buildEvidenceStateFromRecords(records, input.pieces)

  const fromStorage = await fetchEvidenceFromStorageFolder(
    input.organizationId,
    input.workshopId,
    input.jobOrderId,
    input.pieces,
    { userId: input.userId, orderOrgId }
  )
  state = mergeEvidenceForPieces(state, fromStorage, input.pieces)

  if (input.draftEvidence && Object.keys(input.draftEvidence).length > 0) {
    state = mergeEvidenceForPieces(state, input.draftEvidence, input.pieces)
  }

  state = coalesceEvidenceOntoPieces(state, input.pieces)
  return hydrateEvidencePreviewUrls(state)
}

export async function buildEvidenceStateFromRecords(
  records: JobOrderEvidenceRecord[],
  pieces: Array<{ id: string; label: string }>
): Promise<EvidenceStateMap> {
  const state: EvidenceStateMap = {}

  for (const piece of pieces) {
    state[piece.id] = createEmptyPieceEvidence()
  }

  const pendingBefore: string[] = []
  const pendingAfter: string[] = []

  for (const record of records) {
    let piece =
      pieces.find((p) => normalizePieceLabel(p.label) === normalizePieceLabel(record.piece_label)) ??
      pieces.find((p) => p.label === record.piece_label)

    if (!piece && pieces.length === 1) {
      piece = pieces[0]
    }

    const slot = record.evidence_type
    if (piece) {
      assignSlotIfEmpty(state, piece.id, slot, record.storage_path)
    } else if (slot === "before") {
      pendingBefore.push(record.storage_path)
    } else {
      pendingAfter.push(record.storage_path)
    }
  }

  assignUnmappedPathsByPieceOrder(state, pieces, pendingBefore, pendingAfter)
  return coalesceEvidenceOntoPieces(state, pieces)
}

export async function removeEvidenceFile(storagePath: string): Promise<void> {
  if (!storagePath) return
  const { error } = await supabase.storage.from(EVIDENCE_BUCKET).remove([storagePath])
  if (error) throw error
}

export async function syncJobOrderEvidence(
  organizationId: string,
  jobOrderId: string,
  pieces: Array<{ id: string; label: string }>,
  evidence: EvidenceStateMap,
  userId?: string
): Promise<void> {
  const { error: deleteError } = await supabase
    .from("job_order_evidence")
    .delete()
    .eq("job_order_id", jobOrderId)

  if (deleteError) throw deleteError

  const rows: Array<{
    job_order_id: string
    piece_label: string
    evidence_type: EvidenceSlotType
    storage_path: string
    mime_type: string
    captured_by: string | null
  }> = []

  for (const piece of pieces) {
    const state = evidence[piece.id]
    if (!state) continue

    for (const slot of ["before", "after"] as const) {
      const photo = normalizeEvidenceSlot(state[slot])
      if (!photo.storagePath) continue
      assertWebpStoragePath(photo.storagePath)
      rows.push({
        job_order_id: jobOrderId,
        piece_label: piece.label.trim(),
        evidence_type: slot,
        storage_path: photo.storagePath,
        mime_type: "image/webp",
        captured_by: userId ?? null,
      })
    }
  }

  if (rows.length === 0) return

  const { error: insertError } = await supabase.from("job_order_evidence").insert(rows)
  if (insertError) throw insertError
}
