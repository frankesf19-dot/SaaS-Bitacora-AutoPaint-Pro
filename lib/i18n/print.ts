import {
  languageToLocale,
  readStoredLanguage,
  translate,
  translateWithParams,
  type Language,
} from "@/lib/i18n"

export function resolvePrintLanguage(): Language {
  return readStoredLanguage()
}

export function tPrint(key: string, lang?: Language): string {
  return translate(key, lang ?? resolvePrintLanguage())
}

export function tPrintParams(
  key: string,
  params: Record<string, string | number>,
  lang?: Language
): string {
  return translateWithParams(key, lang ?? resolvePrintLanguage(), params)
}

export function localePrint(lang?: Language): string {
  return languageToLocale(lang ?? resolvePrintLanguage())
}

export function formatDateTimePrint(lang?: Language): string {
  return new Date().toLocaleString(localePrint(lang), {
    dateStyle: "long",
    timeStyle: "short",
  })
}

export function tPrintMonth(abbrev: string, lang?: Language): string {
  const key = `months.${abbrev}`
  const out = translate(key, lang ?? resolvePrintLanguage())
  return out === key ? abbrev : out
}

export function formatNumberPrint(value: number, lang?: Language): string {
  return value.toLocaleString(localePrint(lang))
}
