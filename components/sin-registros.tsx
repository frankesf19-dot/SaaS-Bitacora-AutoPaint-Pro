import { cn } from "@/lib/utils"

export function SinRegistros({
  className,
  minHeight = "8rem",
  message = "Sin registros",
}: {
  className?: string
  minHeight?: string
  message?: string
}) {
  return (
    <div
      className={cn("flex items-center justify-center text-sm text-muted-foreground text-center px-4", className)}
      style={{ minHeight }}
    >
      {message}
    </div>
  )
}
