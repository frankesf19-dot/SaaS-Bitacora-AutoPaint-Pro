"use client"

import { useEffect, useState } from "react"
import { useSession } from "@/components/session-provider"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { PinInput } from "@/components/pin-input"
import { Button } from "@/components/ui/button"
import { AlertTriangle, CheckCircle2, User2 } from "lucide-react"
import { toast } from "@/hooks/use-toast"
import { PIN_LENGTH, isValidPin } from "@/lib/auth-pin"
import { updateUserPin } from "@/lib/app-auth"

export function ProfileView() {
  const session = useSession()
  const [displayName, setDisplayName] = useState(session.displayName)
  const [nameFeedback, setNameFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null)
  const [nameSubmitting, setNameSubmitting] = useState(false)
  const [newPin, setNewPin] = useState("")
  const [confirmPin, setConfirmPin] = useState("")
  const [pinFeedback, setPinFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null)
  const [pinSubmitting, setPinSubmitting] = useState(false)

  useEffect(() => {
    setDisplayName(session.displayName)
  }, [session.displayName])

  const handleSaveDisplayName = async () => {
    setNameFeedback(null)
    const trimmed = displayName.trim()
    if (!trimmed) {
      setNameFeedback({ type: "error", message: "El nombre de perfil no puede estar vacío." })
      return
    }
    setNameSubmitting(true)
    try {
      const result = await session.updateDisplayName(trimmed)
      if (!result.ok) {
        setNameFeedback({ type: "error", message: result.error ?? "No se pudo guardar el nombre." })
        toast({ variant: "destructive", title: "Error al guardar", description: result.error })
        return
      }
      setDisplayName(trimmed)
      const message = "Nombre de perfil actualizado."
      setNameFeedback({ type: "success", message })
      toast({
        title: "Perfil actualizado",
        description: message,
        className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
      })
    } finally {
      setNameSubmitting(false)
    }
  }

  const handleChangePin = async () => {
    setPinFeedback(null)
    if (!isValidPin(newPin)) {
      const message = `El PIN debe tener exactamente ${PIN_LENGTH} dígitos numéricos.`
      setPinFeedback({ type: "error", message })
      return
    }
    if (newPin !== confirmPin) {
      setPinFeedback({ type: "error", message: "Los PIN no coinciden." })
      return
    }
    setPinSubmitting(true)
    try {
      await updateUserPin(newPin)
      setNewPin("")
      setConfirmPin("")
      const message = `PIN actualizado correctamente (${PIN_LENGTH} dígitos).`
      setPinFeedback({ type: "success", message })
      toast({
        title: "PIN actualizado",
        description: message,
        className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
      })
    } catch (e) {
      const message = e instanceof Error ? e.message : "No se pudo actualizar el PIN."
      setPinFeedback({ type: "error", message })
      toast({ variant: "destructive", title: "Error al cambiar PIN", description: message })
    } finally {
      setPinSubmitting(false)
    }
  }

  return (
    <div className="p-4 md:p-6">
      <Card className="max-w-xl border-border">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <User2 className="w-4 h-4 text-primary" />
            Mi Perfil
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Nombre de Perfil
            </p>
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="display-name">
                Nombre de Perfil
              </Label>
              <Input
                id="display-name"
                value={displayName}
                maxLength={80}
                autoComplete="nickname"
                onChange={(e) => {
                  setNameFeedback(null)
                  setDisplayName(e.target.value)
                }}
                placeholder="Tu nombre visible"
              />
            </div>
            {nameFeedback && (
              <p
                className={`text-xs flex items-start gap-1 ${
                  nameFeedback.type === "success" ? "text-emerald-700 dark:text-emerald-300" : "text-destructive"
                }`}
              >
                {nameFeedback.type === "success" ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                {nameFeedback.message}
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={nameSubmitting || displayName.trim() === session.displayName.trim()}
              onClick={handleSaveDisplayName}
            >
              {nameSubmitting ? "Guardando…" : "Guardar nombre"}
            </Button>
          </div>

          <div className="border-t border-border pt-4 space-y-2">
            <p>
              <span className="font-semibold">Rol:</span> {session.roleBadge.label}
            </p>
            <p>
              <span className="font-semibold">Sede:</span> {session.displayBranchName}
            </p>
          </div>

          <div className="border-t border-border pt-4 space-y-3">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Cambiar mi PIN de acceso
            </p>
            <div className="space-y-1.5">
              <Label className="text-xs">Nuevo PIN ({PIN_LENGTH} dígitos)</Label>
              <PinInput
                value={newPin}
                onChange={(value) => {
                  setPinFeedback(null)
                  setNewPin(value)
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Confirmar PIN</Label>
              <PinInput
                value={confirmPin}
                onChange={(value) => {
                  setPinFeedback(null)
                  setConfirmPin(value)
                }}
              />
            </div>
            {pinFeedback && (
              <p
                className={`text-xs flex items-start gap-1 ${
                  pinFeedback.type === "success" ? "text-emerald-700 dark:text-emerald-300" : "text-destructive"
                }`}
              >
                {pinFeedback.type === "success" ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                {pinFeedback.message}
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={pinSubmitting || newPin.length !== PIN_LENGTH || confirmPin.length !== PIN_LENGTH}
              onClick={handleChangePin}
            >
              {pinSubmitting ? "Guardando…" : "Actualizar PIN"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
