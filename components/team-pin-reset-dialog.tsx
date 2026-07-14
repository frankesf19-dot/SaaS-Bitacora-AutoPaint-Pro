"use client"

import { useState } from "react"
import { resetUserPin } from "@/app/actions/reset-user-pin"
import { PIN_LENGTH, isValidPin } from "@/lib/auth-pin"
import type { OrgTeamMember } from "@/lib/workshops-store"
import { getSupabaseClient, SUPABASE_CONFIG_ERROR } from "@/lib/supabase"
import { Button } from "@/components/ui/button"
import { PinInput } from "@/components/pin-input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { AlertTriangle } from "lucide-react"
import { toast } from "@/hooks/use-toast"

type Props = {
  member: OrgTeamMember | null
  onClose: () => void
}

export function TeamPinResetDialog({ member, onClose }: Props) {
  const [newPin, setNewPin] = useState("")
  const [confirmPin, setConfirmPin] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleClose = () => {
    setNewPin("")
    setConfirmPin("")
    setError(null)
    onClose()
  }

  const handleSubmit = async () => {
    if (!member) return
    setError(null)

    if (!isValidPin(newPin)) {
      setError(`El PIN debe tener exactamente ${PIN_LENGTH} dígitos numéricos.`)
      return
    }
    if (newPin !== confirmPin) {
      setError("Los PIN no coinciden.")
      return
    }

    const client = getSupabaseClient()
    if (!client) {
      setError(SUPABASE_CONFIG_ERROR)
      return
    }
    const { data: sessionData } = await client.auth.getSession()
    const token = sessionData.session?.access_token
    if (!token) {
      setError("Sesión expirada. Vuelva a iniciar sesión.")
      return
    }

    setSubmitting(true)
    const result = await resetUserPin(token, member.id, newPin, confirmPin)
    setSubmitting(false)

    if (!result.ok) {
      setError(result.error)
      toast({ variant: "destructive", title: "No se pudo cambiar el PIN", description: result.error })
      return
    }

    toast({
      title: "PIN actualizado",
      description: `Nuevo PIN de ${member.name}: ${newPin}`,
      className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
    })
    handleClose()
  }

  return (
    <Dialog open={Boolean(member)} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Restablecer PIN</DialogTitle>
          <DialogDescription>
            {member
              ? `Asigne un PIN de ${PIN_LENGTH} dígitos para ${member.name} (${member.email}).`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <div className="space-y-1.5">
            <Label className="text-xs">Nuevo PIN ({PIN_LENGTH} dígitos)</Label>
            <PinInput
              value={newPin}
              onChange={(value) => {
                setError(null)
                setNewPin(value)
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Confirmar PIN</Label>
            <PinInput
              value={confirmPin}
              onChange={(value) => {
                setError(null)
                setConfirmPin(value)
              }}
            />
          </div>
          {error && (
            <p className="text-xs text-destructive flex items-start gap-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {error}
            </p>
          )}
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={handleClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || newPin.length !== PIN_LENGTH || confirmPin.length !== PIN_LENGTH}
          >
            {submitting ? "Guardando…" : "Guardar PIN"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
