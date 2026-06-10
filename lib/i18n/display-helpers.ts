/** Mapeo categoría interna → clave de traducción */
export const INVENTORY_CATEGORY_KEYS: Record<string, string> = {
  Todos: "inventory.catAll",
  Pintura: "inventory.catPaint",
  Barniz: "inventory.catVarnish",
  Diluyentes: "inventory.catThinners",
  Abrasivos: "inventory.catAbrasives",
  Adhesivos: "inventory.catAdhesives",
  Selladores: "inventory.catSealers",
  Pigmentos: "inventory.catPigments",
  Aditivos: "inventory.catAdditives",
}

export function translateCategory(category: string, t: (key: string) => string): string {
  const key = INVENTORY_CATEGORY_KEYS[category]
  return key ? t(key) : category
}

export function translateMonth(abbrev: string, t: (key: string) => string): string {
  const key = `months.${abbrev}`
  const out = t(key)
  return out === key ? abbrev : out
}
