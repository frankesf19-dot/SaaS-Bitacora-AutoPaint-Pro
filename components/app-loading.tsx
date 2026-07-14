"use client"

export function AppLoading({
  label = "Cargando sistema…",
  debug,
}: {
  label?: string
  debug?: string
}) {
  return (
    <div
      className="min-h-dvh bg-background flex flex-col items-center justify-center gap-4"
      aria-busy="true"
      aria-live="polite"
    >
      <div
        className="h-10 w-10 rounded-full border-[2.5px] border-muted border-t-primary animate-spin"
        aria-hidden
      />
      <p className="text-sm font-medium text-muted-foreground tracking-wide">{label}</p>
      {debug ? (
        <p className="text-xs text-muted-foreground/80 font-mono max-w-xs text-center">{debug}</p>
      ) : null}
    </div>
  )
}
