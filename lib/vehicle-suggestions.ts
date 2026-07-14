/** Armadoras frecuentes en México — sugerencias; el usuario puede escribir otras. */
export const MX_VEHICLE_BRANDS = [
  "Nissan",
  "General Motors",
  "Volkswagen",
  "Toyota",
  "KIA",
  "Chrysler",
  "Ford",
  "Honda",
  "Hyundai",
  "Mazda",
] as const

/** Años sugeridos para selector / autocomplete (2015–2027). */
export const MX_VEHICLE_YEARS = Array.from({ length: 2027 - 2015 + 1 }, (_, i) =>
  String(2027 - i)
)
