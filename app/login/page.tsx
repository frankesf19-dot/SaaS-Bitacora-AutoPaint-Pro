"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Image from "next/image"
import { Delete } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PinVisibilityToggle } from "@/components/pin-input"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  signInWithEmail,
  getBootstrapSession,
  fetchAuthProfile,
  signOut,
} from "@/lib/app-auth"
import { PIN_LENGTH } from "@/lib/auth-pin"
import { validateAuthorizedLoginEmail } from "@/lib/login-email"
import { clearSupabaseAuthStorage } from "@/lib/clear-auth-storage"
import { safeNavigate } from "@/lib/safe-navigate"
import {
  INACTIVE_ACCOUNT_LOGIN_MESSAGE,
  PROFILE_LOAD_ERROR_MESSAGE,
} from "@/lib/session-login-message"
import { cn } from "@/lib/utils"

const LOGO_PATH = "/yatu.png"
const LOGIN_BG_PATH = "/login-bg-side.jpg.jpg"

const KEYS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
] as const

export default function LoginPage() {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [showPin, setShowPin] = useState(false)
  const [error, setError] = useState("")
  const [logoOk, setLogoOk] = useState(true)
  const [shake, setShake] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [enterPulse, setEnterPulse] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const enterPulseTimerRef = useRef<number | null>(null)

  const appendDigit = useCallback((d: string) => {
    setError("")
    setPassword((p) => (p.length >= PIN_LENGTH ? p : p + d))
  }, [])

  const backspace = useCallback(() => {
    setError("")
    setPassword((p) => p.slice(0, -1))
  }, [])

  const triggerShake = useCallback(() => {
    setShake(true)
    window.setTimeout(() => setShake(false), 500)
  }, [])

  const pulseEnterButton = useCallback(() => {
    setEnterPulse(true)
    if (enterPulseTimerRef.current !== null) {
      window.clearTimeout(enterPulseTimerRef.current)
    }
    enterPulseTimerRef.current = window.setTimeout(() => {
      setEnterPulse(false)
      enterPulseTimerRef.current = null
    }, 180)
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const msg = params.get("msg")
    if (msg) setError(msg)
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get("msg")) return

    let cancelled = false
    getBootstrapSession().then((session) => {
      if (!session || cancelled) return
      safeNavigate("/")
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target
      const inUsernameField = el instanceof HTMLInputElement && el.id === "username"

      if (e.key === "Enter") {
        if (inUsernameField) return
        e.preventDefault()
        if (password.length === PIN_LENGTH) {
          pulseEnterButton()
          formRef.current?.requestSubmit()
        } else if (password.length > 0) {
          setError(`El PIN debe tener exactamente ${PIN_LENGTH} dígitos.`)
          triggerShake()
        }
        return
      }

      if (inUsernameField) return

      if (/^[0-9]$/.test(e.key) && password.length < PIN_LENGTH) {
        e.preventDefault()
        appendDigit(e.key)
        return
      }
      if (e.key === "Backspace" && password.length > 0) {
        e.preventDefault()
        backspace()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [password.length, appendDigit, backspace, pulseEnterButton, triggerShake])

  useEffect(() => {
    return () => {
      if (enterPulseTimerRef.current !== null) {
        window.clearTimeout(enterPulseTimerRef.current)
      }
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    const auth = validateAuthorizedLoginEmail(username)
    const pin = password
    if (!auth.ok) {
      setError(auth.error)
      triggerShake()
      return
    }
    const mail = auth.email
    if (pin.length !== PIN_LENGTH) {
      setError(`El PIN debe tener exactamente ${PIN_LENGTH} dígitos.`)
      triggerShake()
      return
    }
    setSubmitting(true)
    try {
      await signInWithEmail(mail, pin)
      const session = await getBootstrapSession()
      if (!session?.user) {
        clearSupabaseAuthStorage()
        setError(PROFILE_LOAD_ERROR_MESSAGE)
        triggerShake()
        return
      }
      const profileResult = await fetchAuthProfile(session.user.id)
      if (!profileResult.ok) {
        await signOut()
        clearSupabaseAuthStorage()
        setError(
          profileResult.kind === "inactive"
            ? INACTIVE_ACCOUNT_LOGIN_MESSAGE
            : PROFILE_LOAD_ERROR_MESSAGE
        )
        triggerShake()
        return
      }
      safeNavigate("/")
    } catch {
      clearSupabaseAuthStorage()
      setError("Usuario o PIN incorrectos.")
      triggerShake()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden font-inter">
      {/* Fondo inmersivo — pantalla completa */}
      <div className="fixed inset-0 z-0" aria-hidden>
        <Image
          src={LOGIN_BG_PATH}
          alt=""
          fill
          priority
          sizes="100vw"
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-black/20" />
      </div>

      <main className="relative z-10 min-h-dvh">
        {/* Texto de impacto — izquierda en escritorio */}
        <div className="pointer-events-none mb-10 max-w-3xl px-5 pt-10 sm:px-8 lg:absolute lg:left-[8%] lg:top-1/2 lg:mb-0 lg:-translate-y-1/2 lg:px-0 xl:left-[10%]">
          <h1 className="max-w-2xl text-3xl font-extrabold leading-[1.1] tracking-tight text-white drop-shadow-lg sm:text-4xl lg:text-5xl xl:text-6xl">
            Precisión y Control de Clase Mundial
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-white/90 drop-shadow-md sm:text-lg lg:mt-6 lg:text-xl">
            Digitalizando la eficiencia en el repintado automotriz
          </p>
        </div>

        {/* Tarjeta + copyright — centrados con aire vertical, más a la derecha */}
        <div className="flex min-h-dvh w-full flex-col items-center justify-center px-5 py-16 sm:px-8 sm:py-20 lg:fixed lg:inset-y-16 lg:right-[11%] lg:min-h-0 lg:w-full lg:max-w-[380px] lg:justify-center lg:px-0 xl:inset-y-[4.5rem] xl:right-[12%] 2xl:inset-y-20 2xl:right-[13%]">
          <div className="flex w-full max-w-[380px] flex-col items-center">
          <div
            className={cn(
              "relative w-full rounded-2xl border border-white/60 bg-white p-5 shadow-2xl shadow-black/20 transition-transform sm:p-6",
              shake && "animate-login-shake"
            )}
          >
            <div
              className="absolute inset-x-0 top-0 h-1 rounded-t-2xl bg-gradient-to-r from-[oklch(0.55_0.22_27)] via-[oklch(0.35_0.12_250)] to-[oklch(0.55_0.18_230)]"
              aria-hidden
            />

            <form
              ref={formRef}
              onSubmit={handleSubmit}
              className="relative flex flex-col items-center gap-5 pt-0.5"
              aria-label="Inicio de sesión"
            >
              <div className="flex flex-col items-center gap-2">
                {logoOk ? (
                  <Image
                    src={LOGO_PATH}
                    alt="Yatu"
                    width={240}
                    height={101}
                    className="h-auto w-[min(240px,70vw)] object-contain"
                    priority
                    onError={() => setLogoOk(false)}
                  />
                ) : (
                  <p className="text-2xl font-bold tracking-tight text-foreground">yatu</p>
                )}
                <p className="text-center text-xs text-muted-foreground">Inicia sesión para continuar</p>
              </div>

              <div className="w-full space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="username" className="text-foreground/90">
                    Usuario
                  </Label>
                  <Input
                    id="username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => {
                      setError("")
                      setUsername(e.target.value)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && password.length === PIN_LENGTH) {
                        pulseEnterButton()
                      }
                    }}
                    className="h-10 border-border/80 bg-background text-sm shadow-inner transition-shadow focus-visible:shadow-md"
                    placeholder="usuario"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Ingrese solo su nombre de usuario asignado.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="pin-display" className="text-foreground/90">
                      PIN de acceso
                    </Label>
                    <div className="flex items-center gap-1">
                      <PinVisibilityToggle visible={showPin} onToggle={() => setShowPin((v) => !v)} />
                      <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                        {password.length}/{PIN_LENGTH}
                      </span>
                    </div>
                  </div>

                  <div
                    id="pin-display"
                    className="mx-auto flex max-w-[252px] flex-wrap justify-center gap-1.5 py-0.5"
                    role="status"
                    aria-live="polite"
                    aria-label={`Dígitos introducidos: ${password.length} de ${PIN_LENGTH}`}
                  >
                    {Array.from({ length: PIN_LENGTH }, (_, i) => (
                      <span
                        key={i}
                        className={cn(
                          "flex h-9 w-8 items-center justify-center rounded-lg border-2 text-base font-semibold tabular-nums transition-all duration-200 sm:h-10 sm:w-9",
                          password[i]
                            ? "border-primary bg-primary/10 text-primary shadow-[inset_0_2px_4px_oklch(0.55_0.18_230_/_0.15)]"
                            : "border-border/70 bg-muted/30 text-transparent shadow-inner"
                        )}
                      >
                        {password[i] ? (showPin ? password[i] : "•") : ""}
                      </span>
                    ))}
                  </div>

                  <div className="grid gap-2 pt-0.5">
                    {KEYS.map((row) => (
                      <div key={row.join()} className="grid grid-cols-3 gap-2">
                        {row.map((digit) => (
                          <button
                            key={digit}
                            type="button"
                            onClick={() => appendDigit(digit)}
                            disabled={password.length >= PIN_LENGTH}
                            className={cn(
                              "flex h-10 items-center justify-center rounded-lg border border-border/80 bg-gradient-to-b from-background to-muted/40 text-base font-semibold text-foreground shadow-sm transition-all",
                              "hover:border-primary/40 hover:bg-primary/5 hover:shadow-md active:scale-[0.96]",
                              "disabled:pointer-events-none disabled:opacity-40"
                            )}
                          >
                            {digit}
                          </button>
                        ))}
                      </div>
                    ))}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={backspace}
                        className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border/80 bg-muted/50 text-xs font-medium text-muted-foreground shadow-sm transition-all hover:bg-destructive/10 hover:text-destructive hover:shadow-md active:scale-[0.96]"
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
                          "flex h-10 items-center justify-center rounded-lg border border-border/80 bg-gradient-to-b from-background to-muted/40 text-base font-semibold shadow-sm transition-all",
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

                <Button
                  type="submit"
                  size="lg"
                  className={cn(
                    "h-10 w-full text-sm font-semibold shadow-md transition-all duration-150",
                    enterPulse && "scale-[0.98] ring-2 ring-primary/60 shadow-lg"
                  )}
                  disabled={submitting}
                  aria-keyshortcuts="Enter"
                >
                  {submitting ? "Entrando…" : "Entrar"}
                </Button>
              </div>
            </form>
          </div>

          <p className="mt-5 text-center text-[11px] text-white/85 lg:hidden">
            Use su usuario asignado y el PIN de {PIN_LENGTH} dígitos proporcionado por su administrador.
          </p>

          <footer className="mt-6 w-full text-center text-[11px] text-white/80 drop-shadow-sm lg:mt-8">
            © GoodVibbes 2026. Todos los derechos reservados.
          </footer>
          </div>
        </div>
      </main>
    </div>
  )
}
