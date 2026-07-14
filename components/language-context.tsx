"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import {
  LANGUAGE_STORAGE_KEY,
  languageToLocale,
  DEFAULT_LANGUAGE,
  normalizeLanguage,
  readStoredLanguage,
  translate,
  translateWithParams,
  type Language,
} from "@/lib/i18n"
import { formatCurrency as fmtCurrency, formatNumber as fmtNumber } from "@/lib/format"

type LanguageContextValue = {
  language: Language
  locale: string
  setLanguage: (lang: Language) => void
  t: (key: string) => string
  tParams: (key: string, params: Record<string, string | number>) => string
  formatNumber: (value: number) => string
  formatCurrency: (value: number) => string
}

const LanguageContext = createContext<LanguageContextValue | null>(null)

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(DEFAULT_LANGUAGE)
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    setLanguageState(normalizeLanguage(readStoredLanguage()))
    setHydrated(true)
  }, [])

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(normalizeLanguage(lang))
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, lang)
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    document.documentElement.lang = language === "zh" ? "zh-Hans" : language
    document.documentElement.dataset.lang = language
  }, [language, hydrated])

  const t = useCallback((key: string) => translate(key, language), [language])

  const tParams = useCallback(
    (key: string, params: Record<string, string | number>) =>
      translateWithParams(key, language, params),
    [language]
  )

  const locale = languageToLocale(language)

  const formatNumber = useCallback((value: number) => fmtNumber(value, locale), [locale])
  const formatCurrency = useCallback((value: number) => fmtCurrency(value, locale), [locale])

  const value = useMemo(
    () => ({ language, locale, setLanguage, t, tParams, formatNumber, formatCurrency }),
    [language, locale, setLanguage, t, tParams, formatNumber, formatCurrency]
  )

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage() {
  const ctx = useContext(LanguageContext)
  if (!ctx) {
    throw new Error("useLanguage debe usarse dentro de LanguageProvider")
  }
  return ctx
}

/** Hook principal para textos traducidos en cualquier componente */
export function useTranslation() {
  return useLanguage()
}
