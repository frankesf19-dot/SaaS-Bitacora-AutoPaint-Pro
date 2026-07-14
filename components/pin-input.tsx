"use client"

import { useState } from "react"
import { Eye, EyeOff } from "lucide-react"
import { Input } from "@/components/ui/input"
import { PIN_LENGTH } from "@/lib/auth-pin"
import { cn } from "@/lib/utils"

const SUCCESS_TOAST_CLASS =
  "border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-50"

type PinInputProps = {
  id?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  className?: string
  inputClassName?: string
  autoComplete?: string
}

export function PinInput({
  id,
  value,
  onChange,
  placeholder,
  disabled,
  className,
  inputClassName,
  autoComplete = "new-password",
}: PinInputProps) {
  const [visible, setVisible] = useState(false)

  return (
    <div className={cn("relative", className)}>
      <Input
        id={id}
        type={visible ? "text" : "password"}
        inputMode="numeric"
        autoComplete={autoComplete}
        maxLength={PIN_LENGTH}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))}
        placeholder={placeholder ?? "•".repeat(PIN_LENGTH)}
        className={cn(
          "pr-10 h-10 border-border/80 bg-background shadow-sm",
          "focus-visible:ring-primary/30 font-mono tabular-nums tracking-widest",
          inputClassName
        )}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        onClick={() => setVisible((current) => !current)}
        className={cn(
          "absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors",
          "hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
          visible && "text-primary",
          disabled && "pointer-events-none opacity-50"
        )}
        aria-label={visible ? "Ocultar PIN" : "Mostrar PIN"}
        aria-pressed={visible}
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  )
}

type PinVisibilityToggleProps = {
  visible: boolean
  onToggle: () => void
  className?: string
}

export function PinVisibilityToggle({ visible, onToggle, className }: PinVisibilityToggleProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        "inline-flex items-center justify-center rounded-md p-1.5 text-muted-foreground transition-colors",
        "hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        visible && "text-primary",
        className
      )}
      aria-label={visible ? "Ocultar PIN" : "Mostrar PIN"}
      aria-pressed={visible}
    >
      {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </button>
  )
}
