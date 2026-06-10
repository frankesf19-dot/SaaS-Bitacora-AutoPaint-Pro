"use client"

import { Languages } from "lucide-react"
import { useTranslation } from "@/components/language-context"
import { LANGUAGES, type Language } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export function LanguageSwitcher() {
  const { language, setLanguage, t } = useTranslation()
  const current = LANGUAGES.find((l) => l.code === language) ?? LANGUAGES[0]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "hidden md:inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors text-xs font-semibold",
            "border-border/80 bg-secondary/50 text-foreground hover:bg-secondary"
          )}
          aria-label={t("header.language")}
        >
          <Languages className="w-3.5 h-3.5 text-muted-foreground" />
          <span className="text-base leading-none" aria-hidden>
            {current.flag}
          </span>
          <span className="uppercase tracking-wide text-[10px] text-muted-foreground">{language}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <p className="text-[11px] text-muted-foreground px-2 py-1.5">{t("header.language")}</p>
        <DropdownMenuRadioGroup
          value={language}
          onValueChange={(v) => setLanguage(v as Language)}
        >
          {LANGUAGES.map((item) => (
            <DropdownMenuRadioItem
              key={item.code}
              value={item.code}
              className="flex items-center gap-2 py-2"
            >
              <span className="text-base leading-none">{item.flag}</span>
              <span className="font-medium">{item.label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
