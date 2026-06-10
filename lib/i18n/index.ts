import translations from "./translations.json"

export type Language = "es" | "en" | "zh"

export const LANGUAGES: Array<{ code: Language; label: string; flag: string }> = [
  { code: "es", label: "Español", flag: "🇲🇽" },
  { code: "en", label: "English", flag: "🇺🇸" },
  { code: "zh", label: "中文", flag: "🇨🇳" },
]

export const LANGUAGE_STORAGE_KEY = "yatu-language"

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

/** Claves con notación por puntos, p. ej. `menu.dashboard` */
export function translate(key: string, language: Language): string {
  const parts = key.split(".")
  let node: unknown = translations

  for (const part of parts) {
    if (typeof node !== "object" || node === null || !(part in node)) {
      return key
    }
    node = (node as Record<string, unknown>)[part]
  }

  if (!isTranslationLeaf(node)) {
    return key
  }

  return node[language] ?? node.es
}

/** Sustituye `{nombre}` en plantillas traducidas */
export function translateWithParams(
  key: string,
  language: Language,
  params: Record<string, string | number>
): string {
  let text = translate(key, language)
  for (const [name, value] of Object.entries(params)) {
    text = text.replace(new RegExp(`\\{${name}\\}`, "g"), String(value))
  }
  return text
}

export function isLanguage(value: string): value is Language {
  return value === "es" || value === "en" || value === "zh"
}

/** Locale BCP-47 para fechas y números (moneda siempre con prefijo $) */
export function languageToLocale(language: Language): string {
  switch (language) {
    case "en":
      return "en-US"
    case "zh":
      return "zh-CN"
    default:
      return "es-MX"
  }
}

export function readStoredLanguage(): Language {
  if (typeof window === "undefined") return "es"
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (stored && isLanguage(stored)) return stored
  } catch {
    /* ignore */
  }
  return "es"
}
