"use client"

import { useEffect, useMemo, useState } from "react"
import { Camera, Loader2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { fetchJobOrderEvidence, createEvidenceSignedUrl } from "@/lib/evidence-storage"
import type { EvidenceSlotType } from "@/lib/evidence-types"

type EvidencePreview = {
  pieceLabel: string
  slot: EvidenceSlotType
  storagePath: string
  previewUrl: string | null
  error?: string | null
}

export function OrderEvidenceLightbox({
  open,
  onOpenChange,
  orderId,
  orderNum,
  organizationId,
  userId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  orderId: string
  orderNum: string
  organizationId: string
  userId?: string
}) {
  const [loading, setLoading] = useState(false)
  const [items, setItems] = useState<EvidencePreview[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !orderId || !organizationId) return
    let cancelled = false

    const load = async () => {
      setLoading(true)
      setLoadError(null)
      setItems([])
      try {
        const records = await fetchJobOrderEvidence(organizationId, orderId, userId ? { userId } : undefined)
        const previews = await Promise.all(
          records.map(async (record) => {
            try {
              const previewUrl = await createEvidenceSignedUrl(record.storage_path)
              return {
                pieceLabel: record.piece_label,
                slot: record.evidence_type,
                storagePath: record.storage_path,
                previewUrl,
                error: null,
              }
            } catch (e) {
              return {
                pieceLabel: record.piece_label,
                slot: record.evidence_type,
                storagePath: record.storage_path,
                previewUrl: null,
                error: e instanceof Error ? e.message : "No se pudo cargar la imagen.",
              }
            }
          })
        )
        if (!cancelled) setItems(previews)
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : "No se pudieron cargar las evidencias.")
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [open, orderId, organizationId, userId])

  const grouped = useMemo(() => {
    const map = new Map<string, { before?: EvidencePreview; after?: EvidencePreview }>()
    for (const item of items) {
      const entry = map.get(item.pieceLabel) ?? {}
      entry[item.slot] = item
      map.set(item.pieceLabel, entry)
    }
    return Array.from(map.entries())
  }, [items])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-primary" />
            Evidencias · {orderNum}
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-muted-foreground">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
            <p className="text-sm">Cargando fotos desde el servidor…</p>
          </div>
        ) : loadError ? (
          <p className="text-sm text-destructive py-6 text-center">{loadError}</p>
        ) : grouped.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            Esta orden no tiene fotos de evidencia registradas.
          </p>
        ) : (
          <div className="space-y-4">
            {grouped.map(([pieceLabel, slots]) => (
              <div key={pieceLabel} className="rounded-xl border border-border p-3 bg-card">
                <p className="text-sm font-semibold mb-2">{pieceLabel}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(["before", "after"] as const).map((slot) => {
                    const photo = slots[slot]
                    const slotLabel = slot === "before" ? "Foto antes" : "Foto después"
                    return (
                      <div key={slot} className="space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          {slotLabel}
                        </p>
                        {photo?.previewUrl ? (
                          <a
                            href={photo.previewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block rounded-lg overflow-hidden border border-border aspect-[4/3] bg-muted"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={photo.previewUrl}
                              alt={`${slotLabel} · ${pieceLabel}`}
                              className="h-full w-full object-cover"
                            />
                          </a>
                        ) : (
                          <div className="rounded-lg border border-dashed border-border aspect-[4/3] flex items-center justify-center text-xs text-muted-foreground px-3 text-center">
                            {photo?.error ?? "Sin foto"}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
