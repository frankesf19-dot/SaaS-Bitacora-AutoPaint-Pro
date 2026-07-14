import fs from "node:fs"
import path from "node:path"
import { loadEnvLocal } from "./helpers/env"
import { bootstrapRbacSuite, writeRbacSuite } from "./helpers/rbac-bootstrap"

const AUTH_DIR = path.resolve(__dirname, ".auth")
const CREDENTIALS_PATH = path.join(AUTH_DIR, "credentials.json")

export type TestCredentials = {
  email: string
  pin: string
  userId: string
  ephemeral: boolean
}

export default async function globalSetup() {
  loadEnvLocal()
  fs.mkdirSync(AUTH_DIR, { recursive: true })

  const rbacSuite = await bootstrapRbacSuite()
  writeRbacSuite(rbacSuite)

  const existingEmail = process.env.TEST_USER_EMAIL?.trim()
  const existingPin = process.env.TEST_USER_PIN?.trim()

  const credentials: TestCredentials =
    existingEmail && existingPin
      ? { email: existingEmail, pin: existingPin, userId: "", ephemeral: false }
      : { ...rbacSuite.bitacorista, ephemeral: true }

  fs.writeFileSync(CREDENTIALS_PATH, JSON.stringify(credentials, null, 2), "utf8")
}
