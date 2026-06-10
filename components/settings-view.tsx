"use client"

import { useSession } from "@/components/session-provider"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { AlertTriangle, Pencil, ShieldCheck, Trash2, User2, Users } from "lucide-react"
import type { DemoGerente } from "@/lib/multi-site-mock"
import { useEffect, useState } from "react"

type PendingDelete = { kind: "branch" | "gerente"; id: string }

export function SettingsView() {
  const session = useSession()
  const { role, displayName, displayBranchName } = session

  const [newBranchName, setNewBranchName] = useState("")
  const [newBranchCity, setNewBranchCity] = useState("")
  const [branchFeedback, setBranchFeedback] = useState<string | null>(null)

  const [newGerenteName, setNewGerenteName] = useState("")
  const [newGerenteMail, setNewGerenteMail] = useState("")
  const [newGerenteBranch, setNewGerenteBranch] = useState(session.branches[0]?.id ?? "")

  const [branchDraft, setBranchDraft] = useState<{ id: string; name: string; cityLabel: string } | null>(null)
  const [branchFormError, setBranchFormError] = useState<string | null>(null)

  const [gerenteDraft, setGerenteDraft] = useState<DemoGerente | null>(null)
  const [gerenteFormError, setGerenteFormError] = useState<string | null>(null)

  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null)

  const isOwner = role === "DISTRIBUIDOR"

  useEffect(() => {
    if (!session.branches.some((b) => b.id === newGerenteBranch)) {
      setNewGerenteBranch(session.branches[0]?.id ?? "")
    }
  }, [session.branches, newGerenteBranch])

  const handleCreateBranch = () => {
    const result = session.addBranch({ name: newBranchName, cityLabel: newBranchCity })
    if (!result.ok) {
      setBranchFeedback(result.reason ?? "No fue posible crear el taller.")
      return
    }
    setNewBranchName("")
    setNewBranchCity("")
    setBranchFeedback(
      result.extraCost
        ? "Taller creado. A partir de este número aplica costo adicional de licencia."
        : "Taller creado correctamente."
    )
  }

  const handleCreateGerente = () => {
    const name = newGerenteName.trim()
    const email = newGerenteMail.trim()
    if (!name || !email || !newGerenteBranch) return
    session.addGerente({ name, email, branchId: newGerenteBranch })
    setNewGerenteName("")
    setNewGerenteMail("")
  }

  const saveBranchDraft = () => {
    if (!branchDraft) return
    const r = session.updateBranch(branchDraft.id, {
      name: branchDraft.name,
      cityLabel: branchDraft.cityLabel,
    })
    if (!r.ok) {
      setBranchFormError(r.reason ?? "No se pudo guardar.")
      return
    }
    setBranchFormError(null)
    setBranchDraft(null)
  }

  const saveGerenteDraft = () => {
    if (!gerenteDraft) return
    const r = session.updateGerente(gerenteDraft.id, {
      name: gerenteDraft.name,
      email: gerenteDraft.email,
      branchId: gerenteDraft.branchId,
    })
    if (!r.ok) {
      setGerenteFormError(r.reason ?? "No se pudo guardar.")
      return
    }
    setGerenteFormError(null)
    setGerenteDraft(null)
  }

  const confirmDelete = () => {
    if (!pendingDelete) return
    if (pendingDelete.kind === "branch") {
      const r = session.removeBranch(pendingDelete.id)
      if (!r.ok) {
        setBranchFeedback(r.reason ?? "No se pudo eliminar el taller.")
      }
    } else {
      session.removeGerente(pendingDelete.id)
    }
    setPendingDelete(null)
  }

  const deleteTargetLabel =
    pendingDelete?.kind === "branch"
      ? (session.branches.find((b) => b.id === pendingDelete.id)?.name ?? "este taller")
      : pendingDelete
        ? (session.gerentes.find((g) => g.id === pendingDelete.id)?.name ?? "este registro")
        : ""

  if (!isOwner) {
    return (
      <div className="p-4 md:p-6">
        <Card className="max-w-xl border-border">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <User2 className="w-4 h-4 text-primary" />
              Perfil
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className="font-semibold">Nombre:</span> {displayName}
            </p>
            <p>
              <span className="font-semibold">Rol:</span> {session.roleBadge.label}
            </p>
            <p>
              <span className="font-semibold">Sede:</span> {displayBranchName}
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="p-4 md:p-6 space-y-4">
      <Tabs defaultValue="admin-red" className="w-full">
        <TabsList>
          {isOwner && <TabsTrigger value="admin-red">Administración de la red</TabsTrigger>}
        </TabsList>

        {isOwner && (
          <TabsContent value="admin-red" className="mt-4 space-y-4">
            <Card className="border shadow-sm">
              <CardHeader className="pb-2 flex items-start justify-between gap-3">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-primary" />
                    Mi Red de Talleres
                  </CardTitle>
                </div>
                <Badge variant="outline" className="text-[10px]">
                  20 talleres incluidos · {session.branches.length}/20
                </Badge>
              </CardHeader>
              <CardContent className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 space-y-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Nombre del taller</Label>
                    <Input
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                      placeholder="Ej. Puebla Norte"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Ciudad / Estado</Label>
                    <Input
                      value={newBranchCity}
                      onChange={(e) => setNewBranchCity(e.target.value)}
                      placeholder="Puebla · Puebla"
                    />
                  </div>
                  <Button
                    onClick={handleCreateBranch}
                    disabled={!newBranchName.trim() || !newBranchCity.trim()}
                  >
                    Crear taller
                  </Button>
                  {branchFeedback && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 shrink-0" /> {branchFeedback}
                    </p>
                  )}
                </div>
                <div className="lg:col-span-7 rounded-xl border border-border bg-muted/20 p-4 space-y-2">
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Talleres activos
                  </p>
                  <ul className="space-y-1.5 text-sm">
                    {session.branches.map((b) => (
                      <li
                        key={b.id}
                        className="flex items-center gap-2 rounded-md border border-border/60 bg-card/80 px-2 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-medium block truncate">{b.name}</span>
                          <span className="text-xs text-muted-foreground">{b.cityLabel}</span>
                        </div>
                        <div className="flex shrink-0 gap-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-foreground"
                            aria-label={`Editar taller ${b.name}`}
                            onClick={() => {
                              setBranchFormError(null)
                              setBranchDraft({ id: b.id, name: b.name, cityLabel: b.cityLabel })
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                            aria-label={`Eliminar taller ${b.name}`}
                            disabled={session.branches.length <= 1}
                            title={
                              session.branches.length <= 1
                                ? "Debe existir al menos un taller"
                                : "Eliminar taller"
                            }
                            onClick={() => setPendingDelete({ kind: "branch", id: b.id })}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </CardContent>
            </Card>

            <Card className="border shadow-sm">
              <CardHeader className="pb-2 flex flex-row items-start justify-between gap-3">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Users className="w-4 h-4 text-primary" />
                    Equipo de Trabajo · Gerentes
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    Asigna un responsable exclusivo por sucursal.
                  </p>
                </div>
              </CardHeader>
              <CardContent className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 space-y-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Nombre</Label>
                    <Input
                      value={newGerenteName}
                      onChange={(e) => setNewGerenteName(e.target.value)}
                      placeholder="Ej. Sofía Ramos"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Correo</Label>
                    <Input
                      value={newGerenteMail}
                      onChange={(e) => setNewGerenteMail(e.target.value)}
                      placeholder="gerente@sucursal.mx"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Sucursal</Label>
                    <Select value={newGerenteBranch} onValueChange={setNewGerenteBranch}>
                      <SelectTrigger className="bg-card">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {session.branches.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button
                    onClick={handleCreateGerente}
                    disabled={!newGerenteName.trim() || !newGerenteMail.trim()}
                  >
                    Registrar gerente
                  </Button>
                </div>
                <div className="lg:col-span-7 rounded-xl border border-border bg-muted/20">
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider px-4 py-2 border-b border-border">
                    Cartera registrada ({session.gerentes.length})
                  </p>
                  <ul className="divide-y divide-border max-h-[260px] overflow-y-auto">
                    {session.gerentes.map((g) => (
                      <li
                        key={g.id}
                        className="px-4 py-2.5 text-sm flex flex-wrap items-center gap-2 gap-y-2"
                      >
                        <span className="font-medium min-w-[120px]">{g.name}</span>
                        <span className="text-muted-foreground text-xs sm:text-sm flex-1 min-w-[140px] break-all">
                          {g.email}
                        </span>
                        <Badge variant="secondary" className="text-[10px]">
                          {session.branches.find((b) => b.id === g.branchId)?.name ?? "Sucursal"}
                        </Badge>
                        <div className="flex w-full sm:w-auto justify-end sm:ml-auto gap-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-foreground"
                            aria-label={`Editar gerente ${g.name}`}
                            onClick={() => {
                              setGerenteFormError(null)
                              setGerenteDraft({ ...g })
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                            aria-label={`Eliminar gerente ${g.name}`}
                            onClick={() => setPendingDelete({ kind: "gerente", id: g.id })}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </CardContent>
            </Card>

            <Dialog
              open={!!branchDraft}
              onOpenChange={(open) => {
                if (!open) {
                  setBranchDraft(null)
                  setBranchFormError(null)
                }
              }}
            >
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Editar taller</DialogTitle>
                  <DialogDescription>Actualiza el nombre visible y la etiqueta de ciudad.</DialogDescription>
                </DialogHeader>
                {branchDraft && (
                  <div className="space-y-3 py-1">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Nombre del taller</Label>
                      <Input
                        value={branchDraft.name}
                        onChange={(e) => setBranchDraft((d) => (d ? { ...d, name: e.target.value } : d))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Ciudad / Estado</Label>
                      <Input
                        value={branchDraft.cityLabel}
                        onChange={(e) => setBranchDraft((d) => (d ? { ...d, cityLabel: e.target.value } : d))}
                      />
                    </div>
                    {branchFormError && (
                      <p className="text-xs text-destructive flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        {branchFormError}
                      </p>
                    )}
                  </div>
                )}
                <DialogFooter className="gap-2 sm:gap-0">
                  <Button type="button" variant="outline" onClick={() => setBranchDraft(null)}>
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    onClick={saveBranchDraft}
                    disabled={!branchDraft?.name.trim() || !branchDraft?.cityLabel.trim()}
                  >
                    Guardar cambios
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog
              open={!!gerenteDraft}
              onOpenChange={(open) => {
                if (!open) {
                  setGerenteDraft(null)
                  setGerenteFormError(null)
                }
              }}
            >
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Editar gerente</DialogTitle>
                  <DialogDescription>Modifica nombre, correo o sucursal asignada.</DialogDescription>
                </DialogHeader>
                {gerenteDraft && (
                  <div className="space-y-3 py-1">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Nombre</Label>
                      <Input
                        value={gerenteDraft.name}
                        onChange={(e) => setGerenteDraft((d) => (d ? { ...d, name: e.target.value } : d))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Correo</Label>
                      <Input
                        value={gerenteDraft.email}
                        onChange={(e) => setGerenteDraft((d) => (d ? { ...d, email: e.target.value } : d))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Sucursal</Label>
                      <Select
                        value={gerenteDraft.branchId}
                        onValueChange={(v) => setGerenteDraft((d) => (d ? { ...d, branchId: v } : d))}
                      >
                        <SelectTrigger className="bg-card">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {session.branches.map((b) => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {gerenteFormError && (
                      <p className="text-xs text-destructive flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        {gerenteFormError}
                      </p>
                    )}
                  </div>
                )}
                <DialogFooter className="gap-2 sm:gap-0">
                  <Button type="button" variant="outline" onClick={() => setGerenteDraft(null)}>
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    onClick={saveGerenteDraft}
                    disabled={!gerenteDraft?.name.trim() || !gerenteDraft?.email.trim()}
                  >
                    Guardar cambios
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <AlertDialog
              open={!!pendingDelete}
              onOpenChange={(open) => {
                if (!open) setPendingDelete(null)
              }}
            >
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    {pendingDelete?.kind === "branch" ? "¿Eliminar este taller?" : "¿Quitar a este gerente?"}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {pendingDelete?.kind === "branch"
                      ? `Se eliminará "${deleteTargetLabel}" de la red. Los gerentes vinculados a esta sede también se quitarán de la cartera. Esta acción no se puede deshacer.`
                      : `Se eliminará de la cartera a "${deleteTargetLabel}". Esta acción no se puede deshacer.`}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={confirmDelete}
                  >
                    Eliminar
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
