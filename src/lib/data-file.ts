import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

function dirs() {
  return [resolve(process.cwd(), '.data'), resolve('/tmp', 'femalebazaar-data')]
}

export function readDataJson<T>(fileName: string, fallback: T): T {
  for (const dir of dirs()) {
    try {
      const file = resolve(dir, fileName)
      if (!existsSync(file)) continue
      return JSON.parse(readFileSync(file, 'utf8')) as T
    } catch {
      // try next folder
    }
  }
  return fallback
}

export function writeDataJson(fileName: string, value: unknown) {
  const body = JSON.stringify(value)
  for (const dir of dirs()) {
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(resolve(dir, fileName), body)
      return true
    } catch {
      // Vercel app folder is read-only; try /tmp next
    }
  }
  return false
}
