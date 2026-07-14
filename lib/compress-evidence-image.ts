const MAX_WIDTH = 1200
const WEBP_QUALITY = 0.8

/**
 * Comprime y convierte a WebP en el navegador antes de subir a Storage.
 */
export async function compressEvidenceImage(file: File): Promise<File> {
  if (typeof window === "undefined") {
    throw new Error("La compresión de evidencia solo está disponible en el navegador.")
  }

  const { default: imageCompression } = await import("browser-image-compression")
  const compressed = await imageCompression(file, {
    maxWidthOrHeight: MAX_WIDTH,
    initialQuality: WEBP_QUALITY,
    fileType: "image/webp",
    useWebWorker: true,
    preserveExif: false,
  })

  const baseName = (file.name.replace(/\.[^.]+$/, "") || "evidence").replace(/[^\w.-]+/g, "_")
  const webpName = baseName.endsWith(".webp") ? baseName : `${baseName}.webp`

  return new File([compressed], webpName, { type: "image/webp", lastModified: Date.now() })
}
