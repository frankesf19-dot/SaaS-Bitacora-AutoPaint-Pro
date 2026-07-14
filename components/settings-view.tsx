"use client"

import { useSession } from "@/components/session-provider"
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
import { AlertTriangle, Building2, CheckCircle2, ImageIcon, KeyRound, Loader2, MapPin, Pencil, ShieldCheck, Trash2, Upload, UserX, Users } from "lucide-react"
import type { OrgTeamMember, Workshop } from "@/lib/workshops-store"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react"
import { useRouter } from "next/navigation"
import { toast } from "@/hooks/use-toast"
import { PIN_LENGTH, isValidPin } from "@/lib/auth-pin"
import { can } from "@/lib/permissions"
import { canResetUserPin } from "@/lib/pin-reset-permissions"
import { TeamPinResetDialog } from "@/components/team-pin-reset-dialog"
import { EmailUsernameInput } from "@/components/email-username-input"
import { DeleteWorkshopDialog } from "@/components/delete-workshop-dialog"
import { PinInput } from "@/components/pin-input"
import type { UserRole } from "@/lib/session-types"
import { ROLE_DISTRIBUIDOR } from "@/lib/session-types"
import { ROLE_BADGE_STYLES } from "@/lib/role-badges"
import {
  canCallerManageTeamMember,
  getCreatableTeamRoles,
  isCreatableTeamRole,
  type CreatableTeamRole,
} from "@/lib/team-member-roles"
import { MAX_ACTIVE_WORKSHOPS, WORKSHOP_LIMIT_REACHED_MESSAGE } from "@/lib/workshop-limits"
import { cn } from "@/lib/utils"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import * as TooltipPrimitive from "@radix-ui/react-tooltip"
import { uploadOrganizationLogoAction, saveOrganizationBrandingAction } from "@/app/actions/branding"
import { countActiveWorkshopsAction } from "@/app/actions/workshops"
import { DEFAULT_PRIMARY_HEX } from "@/lib/brand-color"
import { supabase } from "@/lib/supabase/client"
import { mapBrandingError } from "@/lib/organization-branding"
import {
  clearOrganizationBrandingCache,
  writeOrganizationBrandingCache,
} from "@/lib/organization-branding-cache"
import { clearPendingBranding } from "@/lib/pending-branding"
import { buildOrganizationEmail, parseEmailUsername } from "@/lib/login-email"

type PendingMemberDeactivate = { id: string; email: string }

type RosterRoleFilter = "all" | "gerentes"

const pressableBtnClass = cn(
  "font-semibold shadow-md border transition-all duration-150",
  "hover:shadow-lg active:scale-[0.98] active:shadow-sm active:translate-y-px",
  "disabled:opacity-60 disabled:shadow-none disabled:active:scale-100 disabled:active:translate-y-0"
)

const pressablePrimaryBtnClass = cn(
  pressableBtnClass,
  "bg-primary text-primary-foreground shadow-primary/25 border-primary/30",
  "hover:bg-primary/90 hover:shadow-primary/30"
)

const pressableOutlineBtnClass = cn(
  pressableBtnClass,
  "bg-card text-foreground shadow-black/5 border-primary/30",
  "hover:bg-primary/5 hover:border-primary/50 hover:shadow-primary/10"
)

function RoleBadge({ role, label }: { role: UserRole; label: string }) {
  const style = ROLE_BADGE_STYLES[role]
  return (
    <Badge variant="outline" className={cn("text-[10px] border-primary/30 font-semibold", style.className)}>
      {label}
    </Badge>
  )
}

function IconActionTooltip({
  label,
  children,
}: {
  label: string
  children: ReactElement
}) {
  return (
    <TooltipPrimitive.Root>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        {label}
      </TooltipContent>
    </TooltipPrimitive.Root>
  )
}

function BentoWorkshopCard({
  branch,
  members,
  roleLabel,
  onEdit,
  onDelete,
  canDelete,
}: {
  branch: Workshop
  members: OrgTeamMember[]
  roleLabel: Record<UserRole, string>
  onEdit: () => void
  onDelete: () => void
  canDelete: boolean
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-primary/30 bg-card/80 p-4 shadow-sm",
        "hover:border-primary/50 hover:shadow-md hover:shadow-primary/5 transition-all"
      )}
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
            <h3 className="font-semibold text-foreground truncate">{branch.name}</h3>
          </div>
          <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1 pl-5">
            <MapPin className="w-3 h-3 text-primary/70 shrink-0" />
            {branch.cityLabel}
          </p>
        </div>
        <div className="flex shrink-0 gap-0.5">
          <IconActionTooltip label="Editar taller">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-primary border border-transparent hover:border-primary/30"
              aria-label={`Editar taller ${branch.name}`}
              onClick={onEdit}
            >
              <Pencil className="h-4 w-4" />
            </Button>
          </IconActionTooltip>
          <IconActionTooltip label={canDelete ? "Eliminar taller" : "Debe existir al menos un taller"}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-destructive border border-transparent hover:border-destructive/30"
              aria-label={`Eliminar taller ${branch.name}`}
              disabled={!canDelete}
              onClick={onDelete}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </IconActionTooltip>
        </div>
      </div>
      <div className="border-t border-primary/15 pt-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
          Colaboradores ({members.length})
        </p>
        {members.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sin colaboradores asignados</p>
        ) : (
          <ul className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {members.map((member) => (
              <li key={member.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium truncate text-foreground">{member.name || member.email}</span>
                <RoleBadge role={member.role} label={roleLabel[member.role]} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function VisualIdentityTab() {
  const session = useSession()
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [customName, setCustomName] = useState("")
  const [primaryColor, setPrimaryColor] = useState(DEFAULT_PRIMARY_HEX)
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null)

  useEffect(() => {
    setCustomName(session.organization.custom_name ?? "")
    setPrimaryColor(session.organization.primary_color ?? DEFAULT_PRIMARY_HEX)
  }, [session.organization.custom_name, session.organization.primary_color])

  const getAccessToken = async () => {
    const { data, error } = await supabase.auth.getSession()
    if (error || !data.session?.access_token) {
      throw new Error("Sesión no válida. Vuelva a iniciar sesión.")
    }
    return data.session.access_token
  }

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return
    if (!session.organizationId) {
      const message = "organization_id no disponible. Vuelva a iniciar sesión."
      console.error("[branding] Subida abortada:", { organizationId: session.organizationId })
      setFeedback({ type: "error", message })
      return
    }

    console.info("[branding] Iniciando subida", {
      organizationId: session.organizationId,
      fileName: file.name,
      size: file.size,
    })

    setUploading(true)
    setFeedback(null)
    try {
      const token = await getAccessToken()
      const formData = new FormData()
      formData.append("file", file)
      const result = await uploadOrganizationLogoAction(token, formData)
      if (!result.ok) {
        toast({ variant: "destructive", title: "Error al subir", description: result.error })
        setFeedback({ type: "error", message: result.error })
        return
      }

      clearOrganizationBrandingCache(session.organizationId)
      session.patchOrganizationBranding({ logo_url: result.logo_url })
      writeOrganizationBrandingCache(session.organizationId, {
        customName: session.organization.custom_name,
        primaryColor: session.organization.primary_color,
        logoUrl: result.logo_url,
      })
      await session.refreshOrganizationBranding()
      router.refresh()

      toast({
        title: "Logotipo actualizado",
        description: "El logo ya aparece en el menú lateral.",
        className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
      })
    } catch (error) {
      const message = mapBrandingError(error)
      setFeedback({ type: "error", message })
      toast({ variant: "destructive", title: "Error al subir", description: message })
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const handleSaveBranding = async () => {
    if (!session.organizationId) {
      setFeedback({ type: "error", message: "organization_id no disponible." })
      return
    }
    setSaving(true)
    setFeedback(null)
    try {
      const token = await getAccessToken()
      const result = await saveOrganizationBrandingAction(token, {
        custom_name: customName,
        primary_color: primaryColor,
      })
      if (!result.ok) {
        toast({ variant: "destructive", title: "Error al guardar", description: result.error })
        setFeedback({ type: "error", message: result.error })
        return
      }

      clearOrganizationBrandingCache(session.organizationId)
      session.patchOrganizationBranding({
        custom_name: result.custom_name,
        primary_color: result.primary_color,
        logo_url: result.logo_url,
      })
      writeOrganizationBrandingCache(session.organizationId, {
        customName: result.custom_name,
        primaryColor: result.primary_color,
        logoUrl: result.logo_url ?? session.organization.logo_url,
      })
      clearPendingBranding()
      await session.refreshOrganizationBranding()
      router.refresh()

      toast({
        title: "Identidad visual",
        description: "Marca guardada correctamente.",
        className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
      })
    } catch (error) {
      const message = mapBrandingError(error)
      setFeedback({ type: "error", message })
      toast({ variant: "destructive", title: "Error al guardar", description: message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="border shadow-sm max-w-2xl">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <ImageIcon className="w-4 h-4 text-primary" />
          Identidad Visual
        </CardTitle>
        <p className="text-xs text-muted-foreground mt-1">
          Personalice el nombre, color y logotipo de su plataforma. Los cambios se aplican al instante para toda su red.
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Nombre de la Plataforma</Label>
            <Input
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="bg-card"
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Color Primario</Label>
            <div className="flex items-center gap-3">
              <Input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="h-10 w-14 p-1 cursor-pointer bg-card shrink-0"
                aria-label="Selector de color primario"
              />
              <Input
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                placeholder={DEFAULT_PRIMARY_HEX}
                className="bg-card font-mono text-sm max-w-[140px]"
                maxLength={7}
              />
              <span className="text-[11px] text-muted-foreground hidden sm:inline">
                Botones, iconos activos y bordes
              </span>
            </div>
          </div>
          <Button
            type="button"
            onClick={() => void handleSaveBranding()}
            disabled={saving}
            className={pressablePrimaryBtnClass}
          >
            {saving ? "Guardando…" : "Guardar nombre y color"}
          </Button>
        </div>

        <div className="border-t border-border pt-5 space-y-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Logotipo</p>
          <div className="flex flex-col sm:flex-row gap-4 items-start">
            <div className="rounded-xl border border-border bg-muted/20 p-4 min-h-[120px] min-w-[160px] flex items-center justify-center">
              {session.organization.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={session.organization.logo_url}
                  alt="Logotipo de la organización"
                  className="max-h-20 max-w-[180px] object-contain"
                />
              ) : (
                <p className="text-xs text-muted-foreground text-center px-2">Sin logotipo cargado</p>
              )}
            </div>
            <div className="space-y-3 flex-1 w-full">
              <div className="space-y-1.5">
                <Label className="text-xs">Logotipo de la empresa</Label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  disabled={uploading}
                  className="sr-only"
                  onChange={(e) => void handleFileChange(e.target.files?.[0])}
                />
                <Button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className={pressableOutlineBtnClass}
                >
                  <Upload className="w-4 h-4 mr-2 shrink-0" />
                  {uploading ? "Subiendo…" : "Seleccionar archivo"}
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                PNG, JPG, WEBP o SVG · máximo 2 MB
              </p>
            </div>
          </div>
        </div>

        {feedback && (
          <p
            className={cn(
              "text-xs flex items-start gap-1",
              feedback.type === "success"
                ? "text-emerald-700 dark:text-emerald-300"
                : "text-destructive"
            )}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            )}
            {feedback.message}
          </p>
        )}
        {uploading && <p className="text-xs text-muted-foreground">Subiendo logotipo…</p>}
      </CardContent>
    </Card>
  )
}

export function SettingsView() {
  const session = useSession()

  const [newBranchName, setNewBranchName] = useState("")
  const [newBranchCity, setNewBranchCity] = useState("")
  const [branchFeedback, setBranchFeedback] = useState<string | null>(null)
  const [branchSubmitting, setBranchSubmitting] = useState(false)
  const [activeWorkshopCount, setActiveWorkshopCount] = useState(session.branches.length)

  const [newMemberName, setNewMemberName] = useState("")
  const [newMemberUsername, setNewMemberUsername] = useState("")
  const [newMemberPin, setNewMemberPin] = useState("")
  const [newMemberRole, setNewMemberRole] = useState<CreatableTeamRole>("GERENTE")
  const [newMemberBranch, setNewMemberBranch] = useState(session.branches[0]?.id ?? "")

  const [branchDraft, setBranchDraft] = useState<{ id: string; name: string; cityLabel: string } | null>(null)
  const [branchFormError, setBranchFormError] = useState<string | null>(null)

  const [memberDraft, setMemberDraft] = useState<OrgTeamMember | null>(null)
  const [memberFormError, setMemberFormError] = useState<string | null>(null)
  const [memberFeedback, setMemberFeedback] = useState<{
    type: "success" | "error"
    message: string
  } | null>(null)
  const [memberSubmitting, setMemberSubmitting] = useState(false)

  const [pendingMemberDeactivate, setPendingMemberDeactivate] = useState<PendingMemberDeactivate | null>(null)
  const [branchToDelete, setBranchToDelete] = useState<Workshop | null>(null)
  const [pinResetTarget, setPinResetTarget] = useState<OrgTeamMember | null>(null)
  const [rosterRoleFilter, setRosterRoleFilter] = useState<RosterRoleFilter>("all")

  const canManageNetwork = can(session.role, "settings.network")
  const canManageLocalTeam = can(session.role, "users.manage_local_team")
  const canManageAnyTeam = canManageNetwork || canManageLocalTeam
  const canResetTeamPin = can(session.role, "users.reset_pin")

  const creatableRoles = useMemo(
    () => getCreatableTeamRoles(session.role),
    [session.role]
  )

  const lockedTeamBranchId = canManageLocalTeam ? session.personaHomeBranchId : null

  const roleLabel: Record<UserRole, string> = {
    DISTRIBUIDOR: "Distribuidor",
    GERENTE: "Gerente",
    ADMINISTRADOR: "Administrador",
    BITACORISTA: "Bitacorista",
    PINTOR: "Pintor / Igualador",
    VISOR: "Visor",
  }

  const workshopLimitReached = activeWorkshopCount >= MAX_ACTIVE_WORKSHOPS

  const refreshActiveWorkshopCount = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (!token) {
      setActiveWorkshopCount(session.branches.length)
      return
    }
    const result = await countActiveWorkshopsAction(token)
    if (result.ok) {
      setActiveWorkshopCount(result.count)
    } else {
      setActiveWorkshopCount(session.branches.length)
    }
  }, [session.branches.length])

  const isCorporateGlobal =
    session.role !== ROLE_DISTRIBUIDOR || session.corporateBranchFilter === "global"

  const focusedBranchId = isCorporateGlobal
    ? null
    : session.operationalBranchId ??
      (session.corporateBranchFilter !== "global" ? session.corporateBranchFilter : null)

  const focusedBranch = focusedBranchId
    ? session.branches.find((b) => b.id === focusedBranchId) ?? null
    : null

  const rosterMembers = useMemo(() => {
    const withoutDistribuidor = session.teamMembers.filter((m) => m.role !== "DISTRIBUIDOR")

    if (canManageNetwork) return withoutDistribuidor

    if (canManageLocalTeam) {
      return withoutDistribuidor.filter((member) =>
        canCallerManageTeamMember(session.role, session.personaHomeBranchId, member)
      )
    }

    return session.teamMembers.filter((member) =>
      canResetUserPin(session.role, session.userId, session.personaHomeBranchId, member)
    )
  }, [
    canManageNetwork,
    canManageLocalTeam,
    session.teamMembers,
    session.role,
    session.userId,
    session.personaHomeBranchId,
  ])

  const contextRosterMembers = useMemo(() => {
    if (!focusedBranchId) return rosterMembers
    return rosterMembers.filter((member) => member.branchId === focusedBranchId)
  }, [rosterMembers, focusedBranchId])

  const filteredRosterMembers = useMemo(() => {
    if (rosterRoleFilter !== "gerentes") return contextRosterMembers
    return contextRosterMembers.filter((member) => member.role === "GERENTE")
  }, [contextRosterMembers, rosterRoleFilter])

  const effectiveNewMemberBranch = lockedTeamBranchId ?? focusedBranchId ?? newMemberBranch

  const membersByBranch = useMemo(() => {
    const map = new Map<string, OrgTeamMember[]>()
    for (const branch of session.branches) map.set(branch.id, [])
    for (const member of session.teamMembers) {
      if (member.branchId && map.has(member.branchId)) {
        map.get(member.branchId)!.push(member)
      }
    }
    return map
  }, [session.branches, session.teamMembers])

  useEffect(() => {
    if (creatableRoles.length > 0 && !creatableRoles.includes(newMemberRole)) {
      setNewMemberRole(creatableRoles[0])
    }
  }, [creatableRoles, newMemberRole])

  useEffect(() => {
    if (lockedTeamBranchId) {
      setNewMemberBranch(lockedTeamBranchId)
      return
    }
    if (focusedBranchId) {
      setNewMemberBranch(focusedBranchId)
      return
    }
    if (!session.branches.some((b) => b.id === newMemberBranch)) {
      setNewMemberBranch(session.branches[0]?.id ?? "")
    }
  }, [session.branches, newMemberBranch, focusedBranchId, lockedTeamBranchId])

  useEffect(() => {
    if (!session.organizationId) return
    void session.refreshTeamMembers()
    void refreshActiveWorkshopCount()
  }, [session.organizationId, session.refreshTeamMembers, refreshActiveWorkshopCount])

  useEffect(() => {
    void refreshActiveWorkshopCount()
  }, [session.branches.length, refreshActiveWorkshopCount])

  const handleCreateBranch = async () => {
    const workshopName = newBranchName.trim()
    setBranchSubmitting(true)
    setBranchFeedback(null)
    try {
      const result = await session.addBranch({ name: workshopName, cityLabel: newBranchCity })
      if (!result.ok) {
        setBranchFeedback(result.reason ?? "No fue posible crear el taller.")
        toast({
          variant: "destructive",
          title: "Error al crear taller",
          description: result.reason ?? "No fue posible crear el taller.",
        })
        return
      }
      setNewBranchName("")
      setNewBranchCity("")
      setBranchFeedback(null)
      toast({
        title: "Taller creado",
        description: `Taller ${workshopName} creado con éxito.`,
        className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
      })
      await session.refreshBranches()
      await refreshActiveWorkshopCount()
    } finally {
      setBranchSubmitting(false)
    }
  }

  const handleCreateMember = async () => {
    const displayName = newMemberName.trim()
    const email = buildOrganizationEmail(newMemberUsername)
    if (!displayName) {
      const message = "El nombre completo es obligatorio."
      setMemberFeedback({ type: "error", message })
      return
    }
    if (!email || !effectiveNewMemberBranch) return
    if (!isValidPin(newMemberPin)) {
      const message = `El PIN debe tener exactamente ${PIN_LENGTH} dígitos numéricos.`
      setMemberFeedback({ type: "error", message })
      return
    }

    setMemberFeedback(null)
    setMemberSubmitting(true)
    try {
      const result = await session.addTeamMember({
        displayName,
        email,
        pin: newMemberPin,
        role: newMemberRole,
        branchId: effectiveNewMemberBranch,
      })

      if (!result.ok) {
        const message = result.reason ?? "No se pudo registrar el integrante."
        setMemberFeedback({ type: "error", message })
        toast({
          variant: "destructive",
          title: "Error al registrar",
          description: message,
        })
        return
      }

      setNewMemberName("")
      setNewMemberUsername("")
      setNewMemberPin("")
      const successMessage = `${displayName} quedó registrado como ${roleLabel[newMemberRole]}.`
      setMemberFeedback({ type: "success", message: successMessage })
      toast({
        title: "Integrante registrado",
        description: successMessage,
        className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
      })
    } finally {
      setMemberSubmitting(false)
    }
  }

  const saveBranchDraft = async () => {
    if (!branchDraft) return
    const r = await session.updateBranch(branchDraft.id, {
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

  const saveMemberDraft = async () => {
    if (!memberDraft) return
    const displayName = memberDraft.name.trim()
    if (!displayName) {
      setMemberFormError("El nombre completo es obligatorio.")
      return
    }
    const role = isCreatableTeamRole(memberDraft.role) ? memberDraft.role : undefined

    const r = await session.updateGerente(memberDraft.id, {
      name: memberDraft.name,
      email: buildOrganizationEmail(parseEmailUsername(memberDraft.email)),
      branchId: lockedTeamBranchId ?? memberDraft.branchId,
      role,
    })
    if (!r.ok) {
      setMemberFormError(r.reason ?? "No se pudo guardar.")
      return
    }
    setMemberFormError(null)
    setMemberDraft(null)
  }

  const confirmDeactivateMember = async () => {
    if (!pendingMemberDeactivate) return
    const result = await session.deactivateTeamMember(pendingMemberDeactivate.id)
    if (!result.ok) {
      toast({
        variant: "destructive",
        title: "No se pudo desactivar",
        description: result.reason ?? "Intente de nuevo.",
      })
      return
    }
    toast({
      title: "Integrante desactivado",
      description: `${pendingMemberDeactivate.email} ya no puede iniciar sesión. El histórico se conserva.`,
      className: "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50",
    })
    setPendingMemberDeactivate(null)
  }

  const deactivateMemberTargetLabel = pendingMemberDeactivate?.email ?? "este registro"

  const canEditTeamMember = useCallback(
    (member: OrgTeamMember) =>
      canCallerManageTeamMember(session.role, session.personaHomeBranchId, member),
    [session.role, session.personaHomeBranchId]
  )

  const canDeactivateTeamMember = useCallback(
    (member: OrgTeamMember) => canEditTeamMember(member),
    [canEditTeamMember]
  )

  const handleWorkshopDeleted = async () => {
    if (
      branchToDelete &&
      session.corporateBranchFilter === branchToDelete.id
    ) {
      session.setCorporateBranchFilter("global")
    }
    await session.refreshBranches()
    await refreshActiveWorkshopCount()
  }

  const teamRosterTable = (
    members: OrgTeamMember[],
    showManageActions: boolean,
    showRoleFilter = false
  ) => (
    <div className="rounded-xl border border-primary/25 bg-muted/20 overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-border px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
          Cartera registrada ({members.length})
        </p>
        {showRoleFilter && (
          <div
            className="inline-flex rounded-lg border border-border bg-background p-0.5 self-start sm:self-auto"
            role="tablist"
            aria-label="Filtrar cartera por rol"
          >
            <Button
              type="button"
              role="tab"
              aria-selected={rosterRoleFilter === "all"}
              variant={rosterRoleFilter === "all" ? "secondary" : "ghost"}
              size="sm"
              className="h-7 px-3 text-xs"
              onClick={() => setRosterRoleFilter("all")}
            >
              Todos
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={rosterRoleFilter === "gerentes"}
              variant={rosterRoleFilter === "gerentes" ? "secondary" : "ghost"}
              size="sm"
              className="h-7 px-3 text-xs"
              onClick={() => setRosterRoleFilter("gerentes")}
            >
              Gerentes
            </Button>
          </div>
        )}
      </div>
      {members.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground text-center">Sin registros</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2 font-semibold">Nombre</th>
                <th className="px-4 py-2 font-semibold">Correo</th>
                <th className="px-4 py-2 font-semibold">Rol</th>
                <th className="px-4 py-2 font-semibold">Sucursal</th>
                {showManageActions && <th className="px-4 py-2 font-semibold text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {members.map((member) => (
                <tr key={member.id} className="hover:bg-muted/30">
                  <td className="px-4 py-2.5 font-medium text-foreground">{member.name || "—"}</td>
                  <td className="px-4 py-2.5 break-all text-muted-foreground">{member.email}</td>
                  <td className="px-4 py-2.5">
                    <RoleBadge role={member.role} label={roleLabel[member.role]} />
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {session.branches.find((b) => b.id === member.branchId)?.name ?? "—"}
                  </td>
                  {showManageActions && (
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-0.5">
                        {canResetTeamPin && canResetUserPin(session.role, session.userId, session.personaHomeBranchId, member) && (
                          <IconActionTooltip label="Restablecer PIN">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-primary"
                              aria-label={`Cambiar PIN de ${member.email}`}
                              onClick={() => setPinResetTarget(member)}
                            >
                              <KeyRound className="h-4 w-4" />
                            </Button>
                          </IconActionTooltip>
                        )}
                        {canEditTeamMember(member) && (
                          <IconActionTooltip label="Editar integrante">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-foreground"
                              aria-label={`Editar ${member.email}`}
                              onClick={() => {
                                setMemberFormError(null)
                                setMemberDraft({ ...member })
                              }}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                          </IconActionTooltip>
                        )}
                        {canDeactivateTeamMember(member) && (
                          <IconActionTooltip label="Desactivar integrante">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-destructive"
                              aria-label={`Desactivar ${member.email}`}
                              onClick={() =>
                                setPendingMemberDeactivate({ id: member.id, email: member.email })
                              }
                            >
                              <UserX className="h-4 w-4" />
                            </Button>
                          </IconActionTooltip>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )

  if (!canManageNetwork && !canManageAnyTeam && !canResetTeamPin) {
    return (
      <TooltipProvider delayDuration={200}>
      <div className="p-4 md:p-6 space-y-4">
        <Card className="max-w-lg border-dashed">
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            No hay opciones de configuración disponibles para su rol.
          </CardContent>
        </Card>
      </div>
      </TooltipProvider>
    )
  }

  const teamSectionDescription = canManageNetwork
    ? isCorporateGlobal
      ? "Registre gerentes corporativos y asígnelos a cada sucursal."
      : `Alta de gerentes limitada al taller ${focusedBranch?.name ?? "seleccionado"}.`
    : `Alta y cartera limitadas al taller ${session.branches.find((b) => b.id === lockedTeamBranchId)?.name ?? "asignado"}.`

  const teamWorkshopCard = (
    <Card className="border border-primary/20 shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Users className="w-4 h-4 text-primary" />
          Equipo de Trabajo
        </CardTitle>
        <p className="text-xs text-muted-foreground mt-1">{teamSectionDescription}</p>
      </CardHeader>
      <CardContent className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {canManageAnyTeam && (
          <div className="lg:col-span-5 space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Nombre completo</Label>
              <Input
                value={newMemberName}
                onChange={(e) => {
                  setMemberFeedback(null)
                  setNewMemberName(e.target.value)
                }}
                placeholder="Nombre y apellido"
                maxLength={80}
                className="border-primary/20 focus-visible:ring-primary/30"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Correo electrónico</Label>
              <EmailUsernameInput
                value={newMemberUsername}
                onChange={(value) => {
                  setMemberFeedback(null)
                  setNewMemberUsername(value)
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">PIN de acceso ({PIN_LENGTH} dígitos)</Label>
              <PinInput
                value={newMemberPin}
                onChange={(value) => setNewMemberPin(value)}
                inputClassName="border-primary/20"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Rol</Label>
              <Select value={newMemberRole} onValueChange={(v) => setNewMemberRole(v as CreatableTeamRole)}>
                <SelectTrigger className="bg-card border-primary/20">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {creatableRoles.map((r) => (
                    <SelectItem key={r} value={r}>
                      {roleLabel[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Sucursal</Label>
              <Select
                value={effectiveNewMemberBranch}
                onValueChange={setNewMemberBranch}
                disabled={Boolean(lockedTeamBranchId || focusedBranchId)}
              >
                <SelectTrigger className="bg-card border-primary/20 disabled:opacity-80">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(lockedTeamBranchId || focusedBranchId
                    ? session.branches.filter((b) => b.id === (lockedTeamBranchId ?? focusedBranchId))
                    : session.branches
                  ).map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {(lockedTeamBranchId || focusedBranchId) && (
                <p className="text-[11px] text-muted-foreground">
                  {lockedTeamBranchId
                    ? "Sucursal fijada a su taller asignado."
                    : "Sucursal fijada al taller del encabezado."}
                </p>
              )}
            </div>
            <Button
              className={cn(pressablePrimaryBtnClass, "gap-2")}
              onClick={handleCreateMember}
              disabled={
                memberSubmitting ||
                !newMemberName.trim() ||
                !newMemberUsername.trim() ||
                newMemberPin.length !== PIN_LENGTH ||
                !effectiveNewMemberBranch ||
                session.branches.length === 0
              }
              aria-busy={memberSubmitting}
            >
              {memberSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Registrando…
                </>
              ) : (
                "Registrar"
              )}
            </Button>
            {session.branches.length === 0 && (
              <p className="text-xs text-muted-foreground">Cree al menos un taller antes de registrar integrantes.</p>
            )}
            {memberFeedback && (
              <p
                className={`text-xs flex items-start gap-1 ${
                  memberFeedback.type === "success"
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-destructive"
                }`}
                role="status"
              >
                {memberFeedback.type === "success" ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                {memberFeedback.message}
              </p>
            )}
          </div>
        )}
        <div className={canManageAnyTeam ? "lg:col-span-7" : ""}>
          {teamRosterTable(
            filteredRosterMembers,
            canManageAnyTeam || canResetTeamPin,
            canManageNetwork
          )}
        </div>
      </CardContent>
    </Card>
  )

  const sharedDialogs = (
    <>
      <Dialog
        open={!!memberDraft}
        onOpenChange={(open) => {
          if (!open) {
            setMemberDraft(null)
            setMemberFormError(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Editar integrante</DialogTitle>
            <DialogDescription>Modifica nombre, correo, rol o sucursal asignada.</DialogDescription>
          </DialogHeader>
          {memberDraft && (
            <div className="space-y-3 py-1">
              <div className="space-y-1.5">
                <Label className="text-xs">Nombre completo</Label>
                <Input
                  value={memberDraft.name}
                  maxLength={80}
                  onChange={(e) => setMemberDraft((d) => (d ? { ...d, name: e.target.value } : d))}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Correo</Label>
                <EmailUsernameInput
                  value={parseEmailUsername(memberDraft.email)}
                  onChange={(value) =>
                    setMemberDraft((d) =>
                      d ? { ...d, email: buildOrganizationEmail(value) } : d
                    )
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Rol</Label>
                <Select
                  value={
                    isCreatableTeamRole(memberDraft.role) && creatableRoles.includes(memberDraft.role)
                      ? memberDraft.role
                      : creatableRoles[0]
                  }
                  onValueChange={(v) =>
                    setMemberDraft((d) => (d ? { ...d, role: v as CreatableTeamRole } : d))
                  }
                  disabled={creatableRoles.length <= 1}
                >
                  <SelectTrigger className="bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {creatableRoles.map((r) => (
                      <SelectItem key={r} value={r}>
                        {roleLabel[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Sucursal</Label>
                <Select
                  value={memberDraft.branchId}
                  onValueChange={(v) => setMemberDraft((d) => (d ? { ...d, branchId: v } : d))}
                  disabled={Boolean(lockedTeamBranchId)}
                >
                  <SelectTrigger className="bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(lockedTeamBranchId
                      ? session.branches.filter((b) => b.id === lockedTeamBranchId)
                      : session.branches
                    ).map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {memberFormError && (
                <p className="text-xs text-destructive flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  {memberFormError}
                </p>
              )}
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setMemberDraft(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={saveMemberDraft}
              disabled={!memberDraft?.name.trim() || !parseEmailUsername(memberDraft.email)}
            >
              Guardar cambios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!pendingMemberDeactivate}
        onOpenChange={(open) => {
          if (!open) setPendingMemberDeactivate(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Desactivar a este integrante?</AlertDialogTitle>
            <AlertDialogDescription>
              Se dará de baja a &quot;{deactivateMemberTargetLabel}&quot;. No podrá iniciar sesión, pero se
              conservará su histórico en órdenes de trabajo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={confirmDeactivateMember}
            >
              Desactivar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <TeamPinResetDialog member={pinResetTarget} onClose={() => setPinResetTarget(null)} />
    </>
  )

  if (!canManageNetwork) {
    return (
      <TooltipProvider delayDuration={200}>
      <div className="p-4 md:p-6 space-y-4">
        {teamWorkshopCard}
        {sharedDialogs}
      </div>
      </TooltipProvider>
    )
  }

  return (
    <TooltipProvider delayDuration={200}>
    <div className="p-4 md:p-6 space-y-4">
      <Tabs defaultValue="network" className="space-y-4">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="network">Mi Red</TabsTrigger>
          <TabsTrigger value="branding">Identidad Visual</TabsTrigger>
        </TabsList>

        <TabsContent value="network" className="space-y-4 mt-0">
      {!isCorporateGlobal && focusedBranch && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm flex items-center gap-2">
          <Building2 className="w-4 h-4 text-primary shrink-0" />
          <span>
            <span className="font-semibold text-foreground">{focusedBranch.name}</span>
            <span className="text-muted-foreground"> · {focusedBranch.cityLabel}</span>
          </span>
        </div>
      )}

      {isCorporateGlobal && (
      <Card className="border border-primary/20 shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" />
            Mi Red de Talleres
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 rounded-xl border border-primary/20 bg-muted/10 p-4">
                <div className="lg:col-span-5 space-y-3">
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Alta de talleres
                  </p>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Nombre del taller</Label>
                    <Input
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                      placeholder="Ej. Puebla Norte"
                      className="border-primary/20 focus-visible:ring-primary/30"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Ciudad / Estado</Label>
                    <Input
                      value={newBranchCity}
                      onChange={(e) => setNewBranchCity(e.target.value)}
                      placeholder="Puebla · Puebla"
                      className="border-primary/20 focus-visible:ring-primary/30"
                    />
                  </div>
                  <Button
                    className={cn(pressablePrimaryBtnClass, "gap-2")}
                    onClick={handleCreateBranch}
                    disabled={
                      branchSubmitting ||
                      workshopLimitReached ||
                      !newBranchName.trim() ||
                      !newBranchCity.trim()
                    }
                    aria-busy={branchSubmitting}
                  >
                    {branchSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        Creando taller…
                      </>
                    ) : (
                      "Crear taller"
                    )}
                  </Button>
                  {workshopLimitReached && (
                    <p className="text-xs text-amber-700 dark:text-amber-300 flex items-start gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      {WORKSHOP_LIMIT_REACHED_MESSAGE}
                    </p>
                  )}
                  {branchFeedback && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 shrink-0" /> {branchFeedback}
                    </p>
                  )}
                </div>
                <div className="lg:col-span-7">
                  <div
                    className={cn(
                      "rounded-2xl border border-primary/30 bg-card/80 p-5 shadow-sm h-full",
                      "hover:border-primary/50 hover:shadow-md hover:shadow-primary/5 transition-all",
                      "flex flex-col justify-center min-h-[12rem]"
                    )}
                  >
                    <div className="flex items-center gap-1.5 mb-3">
                      <Building2 className="w-4 h-4 text-primary shrink-0" />
                      <h3 className="font-semibold text-foreground">Talleres activos</h3>
                    </div>
                    <p className="text-4xl font-bold text-primary tabular-nums leading-none">
                      {activeWorkshopCount}
                      <span className="text-xl font-semibold text-muted-foreground">/{MAX_ACTIVE_WORKSHOPS}</span>
                    </p>
                    <p className="text-xs text-muted-foreground mt-3">
                      Sedes activas registradas en su organización.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {session.branches.map((branch) => (
                  <BentoWorkshopCard
                    key={branch.id}
                    branch={branch}
                    members={membersByBranch.get(branch.id) ?? []}
                    roleLabel={roleLabel}
                    canDelete={session.branches.length > 1}
                    onEdit={() => {
                      setBranchFormError(null)
                      setBranchDraft({ id: branch.id, name: branch.name, cityLabel: branch.cityLabel })
                    }}
                    onDelete={() => setBranchToDelete(branch)}
                  />
                ))}
              </div>
        </CardContent>
      </Card>
      )}

      {teamWorkshopCard}
        </TabsContent>

        <TabsContent value="branding" className="mt-0">
          <VisualIdentityTab />
        </TabsContent>
      </Tabs>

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

      <DeleteWorkshopDialog
        workshop={branchToDelete}
        onClose={() => setBranchToDelete(null)}
        onDeleted={handleWorkshopDeleted}
      />

      {sharedDialogs}
    </div>
    </TooltipProvider>
  )
}
