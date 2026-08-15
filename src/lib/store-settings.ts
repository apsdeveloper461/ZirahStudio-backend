import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getSupabase } from './supabase.ts'

const FILE = resolve(process.cwd(), '.data', 'store-config.json')

export type StoreSettings = {
  siteName: string
  tagline: string
  email: string
  phone: string
  currency: string
  timezone: string
  dateFormat: string
  timeFormat: string
  logoUrl: string
  faviconUrl: string
  live: boolean
  maintenance: boolean
  maintenanceMsg: string
  adminName: string
  adminEmail: string
  adminPhone: string
  allowRegister: boolean
  emailVerify: boolean
  guestCheckout: boolean
  productReviews: boolean
  inventory: boolean
  lowStock: boolean
  footer: string
  trackingId: string
  storeAddress: string
  storeCity: string
  storeProvince: string
  storeCountry: string
  codEnabled: boolean
  bankEnabled: boolean
  bankName: string
  bankAccountNumber: string
  bankAccountHolder: string
  bankDiscount: number
  defaultShip: number
  freeShipMin: number
  leopard: boolean
  tcs: boolean
  taxOn: boolean
  taxRate: number
  fromEmail: string
  smtpHost: string
  smtpPort: string
  smsProvider: string
  smsSender: string
  facebook: string
  instagram: string
  tiktok: string
  metaTitle: string
  metaDesc: string
}

export const defaultSettings: StoreSettings = {
  siteName: 'FemaleBazaar',
  tagline: 'Innerwear for every you',
  email: 'support@femalebazaar.com',
  phone: '0300-0000000',
  currency: 'PKR',
  timezone: 'Asia/Karachi',
  dateFormat: 'DD MMM YYYY',
  timeFormat: '12-hour',
  logoUrl: '',
  faviconUrl: '',
  live: true,
  maintenance: false,
  maintenanceMsg: 'We will be back soon. Thank you for your patience.',
  adminName: 'Admin',
  adminEmail: 'admin@femalebazaar.com',
  adminPhone: '0300-0000000',
  allowRegister: true,
  emailVerify: false,
  guestCheckout: true,
  productReviews: true,
  inventory: true,
  lowStock: true,
  footer: '© 2026 FemaleBazaar. All rights reserved.',
  trackingId: '',
  storeAddress: '',
  storeCity: '',
  storeProvince: 'Punjab',
  storeCountry: 'Pakistan',
  codEnabled: true,
  bankEnabled: true,
  bankName: '',
  bankAccountNumber: '',
  bankAccountHolder: '',
  bankDiscount: 150,
  defaultShip: 250,
  freeShipMin: 5000,
  leopard: true,
  tcs: true,
  taxOn: false,
  taxRate: 0,
  fromEmail: 'noreply@femalebazaar.com',
  smtpHost: '',
  smtpPort: '587',
  smsProvider: 'None',
  smsSender: 'FEMALEBZ',
  facebook: '',
  instagram: '',
  tiktok: '',
  metaTitle: 'FemaleBazaar | Innerwear for every you',
  metaDesc: 'Shop bras, panties, and lingerie with comfort and confidence.',
}

function readFileConfig(): Partial<StoreSettings> {
  if (!existsSync(FILE)) return {}
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as Partial<StoreSettings>
  } catch {
    return {}
  }
}

function writeFileConfig(value: StoreSettings) {
  const dir = resolve(process.cwd(), '.data')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const { adminEmail, adminName, adminPhone, smtpHost, smtpPort, ...publicish } = value
  writeFileSync(FILE, JSON.stringify({ ...publicish, adminEmail, adminName, adminPhone, smtpHost, smtpPort }))
}

function asObject(value: unknown): Partial<StoreSettings> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Partial<StoreSettings>
  }
  return {}
}

export function publicSettings(settings: StoreSettings) {
  return {
    siteName: settings.siteName,
    tagline: settings.tagline,
    email: settings.email,
    phone: settings.phone,
    currency: settings.currency,
    live: settings.live,
    maintenance: settings.maintenance,
    maintenanceMsg: settings.maintenanceMsg,
    allowRegister: settings.allowRegister,
    guestCheckout: settings.guestCheckout,
    productReviews: settings.productReviews,
    footer: settings.footer,
    trackingId: settings.trackingId,
    storeCity: settings.storeCity,
    storeProvince: settings.storeProvince,
    storeCountry: settings.storeCountry,
    codEnabled: settings.codEnabled,
    bankEnabled: settings.bankEnabled,
    bankName: settings.bankName,
    bankAccountNumber: settings.bankAccountNumber,
    bankAccountHolder: settings.bankAccountHolder,
    bankDiscount: settings.bankDiscount,
    defaultShip: settings.defaultShip,
    freeShipMin: settings.freeShipMin,
    taxOn: settings.taxOn,
    taxRate: settings.taxRate,
    facebook: settings.facebook,
    instagram: settings.instagram,
    tiktok: settings.tiktok,
    metaTitle: settings.metaTitle,
    metaDesc: settings.metaDesc,
  }
}

export async function getSettingsRow() {
  const supabase = getSupabase()
  const existing = await supabase.from('store_settings').select('*').eq('id', 1).maybeSingle()
  if (existing.data) return existing.data
  const created = await supabase.from('store_settings').insert({ id: 1 }).select('*').single()
  if (created.error) throw created.error
  return created.data
}

export async function loadStoreSettings(): Promise<StoreSettings> {
  const file = readFileConfig()
  try {
    const row = await getSettingsRow()
    return {
      ...defaultSettings,
      ...file,
      ...asObject(row.config),
      codEnabled: row.cod_enabled !== false,
      bankEnabled: row.bank_enabled !== false,
      bankName: row.bank_name || '',
      bankAccountNumber: row.bank_account_number || '',
      bankAccountHolder: row.bank_account_holder || '',
      bankDiscount: Number(row.bank_discount || 150),
    }
  } catch {
    return { ...defaultSettings, ...file }
  }
}

export async function saveStoreSettings(
  patch: Partial<StoreSettings>,
): Promise<StoreSettings> {
  const current = await loadStoreSettings()
  const next: StoreSettings = { ...current, ...patch, storeCountry: 'Pakistan' }
  writeFileConfig(next)

  const payment: Record<string, unknown> = {
    cod_enabled: next.codEnabled,
    bank_enabled: next.bankEnabled,
    bank_name: next.bankName,
    bank_account_number: next.bankAccountNumber,
    bank_account_holder: next.bankAccountHolder,
    bank_discount: next.bankDiscount,
  }
  try {
    const withConfig = { ...payment, config: next }
    await getSettingsRow()
    const updated = await getSupabase()
      .from('store_settings')
      .update(withConfig)
      .eq('id', 1)
      .select('*')
      .single()
    if (updated.error) {
      await getSupabase().from('store_settings').update(payment).eq('id', 1)
    }
  } catch {
    // File copy is already saved if the database is unavailable.
  }
  return next
}
