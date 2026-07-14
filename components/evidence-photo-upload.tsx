"use client"

import { useId, useRef } from "react"
import { Camera, Loader2, RefreshCw, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ACTION_PRESS_CLASS } from "@/lib/ui/action-button"
import type { EvidencePhotoSlot, EvidenceSlotType } from "@/lib/evidence-types"
import { normalizeEvidenceSlot } from "@/lib/evidence-types"

interface EvidencePhotoUploadProps {
  pieceLabel: string
  slot: EvidenceSlotType
  slotState: EvidencePhotoSlot | boolean | undefined
  emphasized?: boolean
  onSelectFile: (file: File) => void
  onDelete?: () => void
  disabled?: boolean
}

export function EvidencePhotoUpload({
  pieceLabel,
  slot,
  slotState,
  emphasized = false,
  onSelectFile,
  onDelete,
  disabled = false,
}: EvidencePhotoUploadProps) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const state = normalizeEvidenceSlot(slotState)
  const hasPhoto = Boolean(state.storagePath)
  const filled = hasPhoto && Boolean(state.previewUrl)
  const slotLabel = slot === "before" ? "Foto antes" : "Foto después"
  const subtitle = slot === "before" ? "Estado inicial" : "Resultado final"

  return (
    <div className="relative space-y-2">
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        disabled={disabled || state.uploading}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onSelectFile(file)
          e.target.value = ""
        }}
      />
      <label
        htmlFor={inputId}
        className={cn(
          "block rounded-xl border-2 border-dashed overflow-hidden transition-all",
          hasPhoto ? "cursor-default" : "cursor-pointer",
          emphasized ? "p-4 md:p-5" : "aspect-[4/3]",
          state.uploading && "pointer-events-none opacity-80",
          filled
            ? "border-emerald-400 bg-emerald-50/80 scale-[1.01]"
            : hasPhoto
              ? "border-emerald-300 bg-emerald-50/40"
              : "border-border bg-secondary/20 hover:border-primary/40"
        )}
      >
        {hasPhoto && state.previewUrl ? (
          <div className="relative w-full aspect-[4/3] bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={state.previewUrl}
              alt={`${slotLabel} · ${pieceLabel}`}
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-2 py-2">
              <p className="text-[11px] font-semibold text-white">{slotLabel} ✓</p>
              <p className="text-[10px] text-white/85">WebP optimizado</p>
            </div>
            {!state.uploading && (
              <div className="absolute top-2 right-2 rounded-full bg-background/90 border border-border p-1.5 shadow-sm">
                <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
              </div>
            )}
          </div>
        ) : hasPhoto && !state.previewUrl && !state.error ? (
          <div className="flex flex-col items-center justify-center min-h-[120px] gap-2 px-3">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <p className="text-[10px] text-muted-foreground text-center">Cargando foto del servidor…</p>
          </div>
        ) : hasPhoto && state.error ? (
          <div className="flex flex-col items-center justify-center min-h-[120px] gap-2 px-3 text-center">
            <p className="text-[10px] text-destructive">{state.error}</p>
            <p className="text-[10px] text-muted-foreground">La evidencia existe; use Reemplazar si no se visualiza.</p>
          </div>
        ) : (
          <div
            className={cn(
              "flex flex-col items-center justify-center text-center gap-2",
              emphasized ? "min-h-[120px]" : "h-full px-3 py-4"
            )}
          >
            {state.uploading ? (
              <Loader2 className={cn("animate-spin text-primary", emphasized ? "w-8 h-8" : "w-5 h-5")} />
            ) : (
              <Camera className={cn("text-muted-foreground", emphasized ? "w-8 h-8" : "w-5 h-5")} />
            )}
            <div className="space-y-0.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-foreground">{slotLabel}</p>
              <p className="text-[10px] text-muted-foreground">{subtitle}</p>
            </div>
            {state.uploading && (
              <p className="text-[10px] text-primary font-medium">Optimizando WebP…</p>
            )}
          </div>
        )}
        {state.error && (
          <p className="px-2 py-1.5 text-[10px] text-destructive bg-destructive/5 border-t border-destructive/20">
            {state.error}
          </p>
        )}
      </label>
      {hasPhoto && !disabled && !state.uploading && (
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={cn("flex-1 text-xs", ACTION_PRESS_CLASS)}
            onClick={() => inputRef.current?.click()}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reemplazar
          </Button>
          {onDelete && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className={cn("flex-1 text-xs text-destructive hover:text-destructive", ACTION_PRESS_CLASS)}
              onClick={() => onDelete()}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Eliminar
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
