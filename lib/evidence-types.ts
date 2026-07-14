export type EvidenceSlotType = "before" | "after"

export interface EvidencePhotoSlot {
  storagePath: string | null
  previewUrl: string | null
  uploading?: boolean
  error?: string | null
}

export interface EvidencePieceState {
  before: EvidencePhotoSlot
  after: EvidencePhotoSlot
}

export type EvidenceStateMap = Record<string, EvidencePieceState>

/** Formato serializable en draft_wizard (sin blob URLs). */
export type SerializedEvidenceStateMap = Record<
  string,
  {
    before?: { storagePath: string | null }
    after?: { storagePath: string | null }
  }
>

export function createEmptyEvidenceSlot(): EvidencePhotoSlot {
  return { storagePath: null, previewUrl: null }
}

export function createEmptyPieceEvidence(): EvidencePieceState {
  return { before: createEmptyEvidenceSlot(), after: createEmptyEvidenceSlot() }
}

export function normalizeEvidenceSlot(
  slot: EvidencePhotoSlot | boolean | undefined
): EvidencePhotoSlot {
  if (typeof slot === "boolean") {
    return slot ? { storagePath: null, previewUrl: null } : createEmptyEvidenceSlot()
  }
  if (!slot) return createEmptyEvidenceSlot()
  return {
    storagePath: slot.storagePath ?? null,
    previewUrl: slot.previewUrl ?? null,
    uploading: slot.uploading,
    error: slot.error ?? null,
  }
}

export function normalizePieceEvidence(
  piece: Partial<EvidencePieceState> | { before?: boolean; after?: boolean } | undefined
): EvidencePieceState {
  if (!piece) return createEmptyPieceEvidence()
  return {
    before: normalizeEvidenceSlot(piece.before as EvidencePhotoSlot | boolean | undefined),
    after: normalizeEvidenceSlot(piece.after as EvidencePhotoSlot | boolean | undefined),
  }
}

export function isEvidenceSlotFilled(slot: EvidencePhotoSlot | boolean | undefined): boolean {
  const normalized = normalizeEvidenceSlot(slot)
  return Boolean(normalized.storagePath && normalized.previewUrl)
}

export function serializeEvidenceState(evidence: EvidenceStateMap): SerializedEvidenceStateMap {
  const out: SerializedEvidenceStateMap = {}
  for (const [pieceId, piece] of Object.entries(evidence)) {
    const before = normalizeEvidenceSlot(piece.before)
    const after = normalizeEvidenceSlot(piece.after)
    out[pieceId] = {
      before: before.storagePath ? { storagePath: before.storagePath } : undefined,
      after: after.storagePath ? { storagePath: after.storagePath } : undefined,
    }
  }
  return out
}

export function deserializeEvidenceState(raw: SerializedEvidenceStateMap | undefined): EvidenceStateMap {
  if (!raw) return {}
  const out: EvidenceStateMap = {}
  for (const [pieceId, piece] of Object.entries(raw)) {
    out[pieceId] = {
      before: {
        storagePath: piece.before?.storagePath ?? null,
        previewUrl: null,
      },
      after: {
        storagePath: piece.after?.storagePath ?? null,
        previewUrl: null,
      },
    }
  }
  return out
}
