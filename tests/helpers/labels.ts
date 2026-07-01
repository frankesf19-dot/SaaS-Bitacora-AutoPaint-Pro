/** Etiquetas UI en español e inglés para pruebas E2E resilientes al idioma. */
export const UI = {
  enter: /Entrar|Sign in|Log in/i,
  newBitacora: /Nueva bitácora|New Log Entry/i,
  newWorkOrder: /Nueva Orden de Trabajo|New Work Order/i,
  next: /^Siguiente$/i,
  orderNum: /Orden #|Order #/i,
  client: /Cliente \/ Aseguradora|Client \/ Insurer/i,
  advisor: /Consultor \/ Asesor|Consultant \/ Advisor/i,
  pyramid: /Pirámide|Pyramid/i,
  brand: /^Marca$|^Brand$/i,
  line: /Línea \/ Tipo|Line \/ Type/i,
  year: /^Año$|^Year$/i,
  plates: /Placas|Plates/i,
  colorCode: /Código de color|Color code/i,
  colorName: /Nombre del color|Color name/i,
  painterSelect: /Seleccionar pintor|Select painter/i,
  piece: /^Pieza$|^Part$/i,
  mode: /^Modo$|^Mode$/i,
  step3: /Paso 3 de 6|Step 3 of 6/i,
} as const

/** Los Label del wizard no siempre enlazan con htmlFor; localiza el input bajo el texto de etiqueta. */
export function fieldInput(page: Page, label: RegExp | string): Locator {
  return page
    .locator("div.space-y-1\\.5")
    .filter({ has: page.getByText(label) })
    .locator("input, select, textarea")
    .first()
}

export async function fillField(page: Page, label: RegExp | string, value: string) {
  await fieldInput(page, label).fill(value)
}
