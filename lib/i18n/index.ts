import translations from "./translations.json"

export type Language = "es" | "en" | "zh"

export const LANGUAGES: Array<{ code: Language; label: string; flag: string }> = [
  { code: "es", label: "Español", flag: "🇲🇽" },
  { code: "en", label: "English", flag: "🇺🇸" },
  { code: "zh", label: "中文", flag: "🇨🇳" },
]

export const LANGUAGE_STORAGE_KEY = "yatu-language"
export const DEFAULT_LANGUAGE: Language = "es"

type TranslationLeaf = Record<Language, string>

function isTranslationLeaf(value: unknown): value is TranslationLeaf {
  return (
    typeof value === "object" &&
    value !== null &&
    "es" in value &&
    "en" in value &&
    "zh" in value
  )
}

/** Garantiza un idioma válido; nunca devuelve null/undefined. */
export function normalizeLanguage(value: unknown): Language {
  if (typeof value === "string" && isLanguage(value)) return value
  return DEFAULT_LANGUAGE
}

/** Claves con notación por puntos, p. ej. `menu.dashboard` */
export function translate(key: string, language: Language): string {
  const lang = normalizeLanguage(language)
  const parts = (key || "").split(".")
  let node: unknown = translations

  for (const part of parts) {
    if (!part || typeof node !== "object" || node === null || !(part in node)) {
      return key || ""
    }
    node = (node as Record<string, unknown>)[part]
  }

  if (!isTranslationLeaf(node)) {
    return key || ""
  }

  const text = node[lang] ?? node.es
  return typeof text === "string" ? text : key || ""
}

/** Sustituye `{nombre}` en plantillas traducidas */
export function translateWithParams(
  key: string,
  language: Language,
  params: Record<string, string | number>
): string {
  let text = translate(key, language)
  if (typeof text !== "string") text = key || ""
  for (const [name, value] of Object.entries(params ?? {})) {
    text = text.replace(new RegExp(`\\{${name}\\}`, "g"), String(value ?? ""))
  }
  return text
}

export function isLanguage(value: string): value is Language {
  return value === "es" || value === "en" || value === "zh"
}

/** Locale BCP-47 para fechas y números (moneda siempre con prefijo $) */
export function languageToLocale(language: Language): string {
  const lang = normalizeLanguage(language)
  switch (lang) {
    case "en":
      return "en-US"
    case "zh":
      return "zh-CN"
    default:
      return "es-MX"
  }
}

export function readStoredLanguage(): Language {
  if (typeof window === "undefined") return DEFAULT_LANGUAGE
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (stored && isLanguage(stored)) return stored
  } catch {
    /* ignore */
  }
  try {
    const browserLang = navigator.language?.split("-")[0]
    if (browserLang && isLanguage(browserLang)) return browserLang
  } catch {
    /* ignore */
  }
  return DEFAULT_LANGUAGE
}
