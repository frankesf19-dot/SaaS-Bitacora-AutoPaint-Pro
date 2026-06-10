"use client"

import { useCallback, useEffect, useState } from "react"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { Delete } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { isAppAuthenticated, setAppAuthenticated } from "@/lib/app-auth"
import { cn } from "@/lib/utils"

const LOGO_PATH = "/yatu.png"
const PIN_LENGTH = 4

const KEYS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
] as const

export default function LoginPage() {
  const router = useRouter()
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [logoOk, setLogoOk] = useState(true)
  const [shake, setShake] = useState(false)

  const appendDigit = useCallback((d: string) => {
    setError("")
    setPassword((p) => (p.length >= PIN_LENGTH ? p : p + d))
  }, [])

  const backspace = useCallback(() => {
    setError("")
    setPassword((p) => p.slice(0, -1))
  }, [])

  useEffect(() => {
    if (isAppAuthenticated()) {
      router.replace("/")
    }
  }, [router])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target
      if (el instanceof HTMLInputElement && el.id === "user") return

      if (/^[0-9]$/.test(e.key) && password.length < PIN_LENGTH) {
        e.preventDefault()
        appendDigit(e.key)
        return
      }
      if (e.key === "Backspace" && password.length > 0) {
        if (!(el instanceof HTMLInputElement && el.id === "user")) {
          e.preventDefault()
          backspace()
        }
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [password.length, appendDigit, backspace])

  const triggerShake = useCallback(() => {
    setShake(true)
    window.setTimeout(() => setShake(false), 500)
  }, [])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    const u = username.trim().toLowerCase()
    const p = password
    if (u === "admin" && p === "1234") {
      setAppAuthenticated()
      router.replace("/")
      return
    }
    setError("Usuario o PIN incorrectos.")
    triggerShake()
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-white flex flex-col items-center justify-center px-4 py-10 sm:px-6">
      {/* Fondo decorativo */}
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_120%_80%_at_50%_-20%,oklch(0.55_0.18_230_/_0.12),transparent_55%)]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -top-32 -right-24 h-96 w-96 rounded-full bg-[radial-gradient(circle,oklch(0.55_0.22_27_/_0.08),transparent_70%)] blur-2xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-40 -left-20 h-[28rem] w-[28rem] rounded-full bg-[radial-gradient(circle,oklch(0.35_0.12_250_/_0.1),transparent_65%)] blur-2xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:linear-gradient(oklch(0.90_0.01_240_/_0.5)_1px,transparent_1px),linear-gradient(90deg,oklch(0.90_0.01_240_/_0.5)_1px,transparent_1px)] [background-size:48px_48px]"
        aria-hidden
      />

      <div
        className={cn(
          "relative w-full max-w-[400px] rounded-2xl border border-border/60 bg-card/80 p-8 shadow-[0_24px_80px_-16px_oklch(0.20_0.04_250_/_0.12),0_0_0_1px_oklch(1_0_0_/_0.6)_inset] backdrop-blur-md transition-transform sm:p-10",
          shake && "animate-login-shake"
        )}
      >
        <div
          className="absolute inset-x-0 top-0 h-1 rounded-t-2xl bg-gradient-to-r from-[oklch(0.55_0.22_27)] via-[oklch(0.35_0.12_250)] to-[oklch(0.55_0.18_230)]"
          aria-hidden
        />

        <form onSubmit={handleSubmit} className="flex flex-col items-center gap-8 pt-1">
          <div className="flex flex-col items-center gap-3">
            {logoOk ? (
              <Image
                src={LOGO_PATH}
                alt="Yatu"
                width={260}
                height={110}
                className="h-auto w-[min(260px,78vw)] object-contain drop-shadow-sm"
                priority
                onError={() => setLogoOk(false)}
              />
            ) : (
              <p className="text-2xl font-bold tracking-tight text-foreground">yatu</p>
            )}
            <p className="text-center text-sm text-muted-foreground">Inicia sesión para continuar</p>
          </div>

          <div className="w-full space-y-6">
            <div className="space-y-2">
              <Label htmlFor="user" className="text-foreground/90">
                Usuario
              </Label>
              <Input
                id="user"
                name="user"
                autoComplete="username"
                value={username}
                onChange={(e) => {
                  setError("")
                  setUsername(e.target.value)
                }}
                className="h-11 border-border/80 bg-background/60 shadow-inner transition-shadow focus-visible:shadow-md"
                placeholder="admin"
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label htmlFor="pin-display" className="text-foreground/90">
                  PIN de acceso
                </Label>
                <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                  {password.length}/{PIN_LENGTH}
                </span>
              </div>

              <div
                id="pin-display"
                className="flex justify-center gap-3 py-1"
                role="status"
                aria-live="polite"
                aria-label={`Dígitos introducidos: ${password.length} de ${PIN_LENGTH}`}
              >
                {Array.from({ length: PIN_LENGTH }, (_, i) => (
                  <span
                    key={i}
                    className={cn(
                      "flex h-12 w-10 items-center justify-center rounded-xl border-2 text-lg font-semibold tabular-nums transition-all duration-200",
                      password[i]
                        ? "border-primary bg-primary/10 text-primary shadow-[inset_0_2px_4px_oklch(0.55_0.18_230_/_0.15)]"
                        : "border-border/70 bg-muted/30 text-transparent shadow-inner"
                    )}
                  >
                    {password[i] ? "•" : ""}
                  </span>
                ))}
              </div>

              <div className="grid gap-2.5 pt-1">
                {KEYS.map((row) => (
                  <div key={row.join()} className="grid grid-cols-3 gap-2.5">
                    {row.map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => appendDigit(digit)}
                        disabled={password.length >= PIN_LENGTH}
                        className={cn(
                          "flex h-12 items-center justify-center rounded-xl border border-border/80 bg-gradient-to-b from-background to-muted/40 text-lg font-semibold text-foreground shadow-sm transition-all",
                          "hover:border-primary/40 hover:bg-primary/5 hover:shadow-md active:scale-[0.96]",
                          "disabled:pointer-events-none disabled:opacity-40"
                        )}
                      >
                        {digit}
                      </button>
                    ))}
                  </div>
                ))}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={backspace}
                    className="flex h-12 items-center justify-center gap-2 rounded-xl border border-border/80 bg-muted/50 text-sm font-medium text-muted-foreground shadow-sm transition-all hover:bg-destructive/10 hover:text-destructive hover:shadow-md active:scale-[0.96]"
                    aria-label="Borrar último dígito"
                  >
                    <Delete className="h-4 w-4 shrink-0" />
                    Borrar
                  </button>
                  <button
                    type="button"
                    onClick={() => appendDigit("0")}
                    disabled={password.length >= PIN_LENGTH}
                    className={cn(
                      "flex h-12 items-center justify-center rounded-xl border border-border/80 bg-gradient-to-b from-background to-muted/40 text-lg font-semibold shadow-sm transition-all",
                      "hover:border-primary/40 hover:bg-primary/5 hover:shadow-md active:scale-[0.96]",
                      "disabled:pointer-events-none disabled:opacity-40"
                    )}
                  >
                    0
                  </button>
                </div>
              </div>
            </div>

            {error ? (
              <p className="text-center text-sm font-medium text-destructive" role="alert">
                {error}
              </p>
            ) : null}

            <Button type="submit" size="lg" className="h-12 w-full text-base font-semibold shadow-md">
              Entrar
            </Button>
          </div>
        </form>
      </div>

      <p className="relative mt-8 max-w-sm text-center text-[11px] text-muted-foreground/80">
        Introduce el usuario y el PIN con el teclado numérico. Demostración: admin / 1234.
      </p>
    </div>
  )
}
