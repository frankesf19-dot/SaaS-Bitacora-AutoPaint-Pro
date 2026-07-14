"use client"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

const EXPECTED_PROFILE_COLUMNS = [
  "id (uuid, = auth.users.id)",
  "organization_id (uuid, FK organizations)",
  "workshop_id (uuid, opcional)",
  "role (user_role: DISTRIBUIDOR | GERENTE | ADMINISTRADOR | BITACORISTA | PINTOR | VISOR)",
  "display_name (text)",
  "email (text)",
  "avatar_url (text, opcional)",
  "is_active (boolean, default true)",
  "created_at / updated_at (timestamptz)",
]

type Props = {
  title: string
  message: string
  details?: string | null
  userEmail?: string | null
  onSignOut: () => void
}

export function ProfileBootstrapError({ title, message, details, userEmail, onSignOut }: Props) {
  return (
    <div className="min-h-dvh bg-background flex items-center justify-center p-6">
      <Card className="w-full max-w-2xl border-destructive/40">
        <CardHeader>
          <CardTitle className="text-destructive">{title}</CardTitle>
          <p className="text-sm text-muted-foreground">
            La sesión de Supabase Auth es válida
            {userEmail ? ` (${userEmail})` : ""}, pero no se pudo cargar el perfil de la aplicación.
          </p>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="font-medium text-foreground">{message}</p>

          <div className="rounded-lg border border-border bg-muted/40 p-4 space-y-2">
            <p className="font-semibold text-foreground">Columnas esperadas en public.profiles</p>
            <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
              {EXPECTED_PROFILE_COLUMNS.map((col) => (
                <li key={col}>{col}</li>
              ))}
            </ul>
          </div>

          {details ? (
            <details className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer font-medium text-foreground">
                Detalle técnico (Supabase / PostgREST)
              </summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all text-xs text-muted-foreground">
                {details}
              </pre>
            </details>
          ) : null}

          <div className="rounded-lg border border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/30 p-3 text-xs text-amber-950 dark:text-amber-100">
            Si aparece timeout o <strong>42P17</strong>, abra Supabase → SQL Editor y ejecute{" "}
            <code className="font-mono">00006_bootstrap_profile_rpc.sql</code> (o{" "}
            <code className="font-mono">00003_fix_profiles_rls_recursion.sql</code>) del repositorio.
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => window.location.reload()}>
              Reintentar
            </Button>
            <Button type="button" variant="destructive" onClick={onSignOut}>
              Cerrar sesión
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
