"use client"

import { Input } from "@/components/ui/input"
import { LOGIN_EMAIL_SUFFIX, sanitizeEmailUsername } from "@/lib/login-email"
import { cn } from "@/lib/utils"

type EmailUsernameInputProps = {
  id?: string
  value: string
  onChange: (username: string) => void
  disabled?: boolean
  className?: string
  inputClassName?: string
}

export function EmailUsernameInput({
  id,
  value,
  onChange,
  disabled,
  className,
  inputClassName,
}: EmailUsernameInputProps) {
  return (
    <div
      className={cn(
        "flex items-stretch rounded-md border border-primary/20 bg-background overflow-hidden focus-within:ring-2 focus-within:ring-primary/30",
        disabled && "opacity-70",
        className
      )}
    >
      <Input
        id={id}
        type="text"
        inputMode="email"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(sanitizeEmailUsername(e.target.value))}
        placeholder="usuario"
        className={cn(
          "border-0 rounded-none shadow-none focus-visible:ring-0 focus-visible:ring-offset-0",
          inputClassName
        )}
      />
      <span
        className="inline-flex items-center px-3 text-sm text-muted-foreground bg-muted/40 border-l border-primary/15 shrink-0 select-none"
        aria-hidden
      >
        {LOGIN_EMAIL_SUFFIX}
      </span>
    </div>
  )
}
