import fs from "node:fs"
import path from "node:path"
import type { TestCredentials } from "../global-setup"

const CREDENTIALS_PATH = path.resolve(__dirname, "../.auth/credentials.json")

export function readTestCredentials(): TestCredentials {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error(
      "No se encontraron credenciales E2E. Ejecute playwright test (global-setup) o defina TEST_USER_EMAIL y TEST_USER_PIN."
    )
  }
  return JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf8")) as TestCredentials
}
