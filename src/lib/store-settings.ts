import { readDataJson, writeDataJson } from './data-file.js'
import { getStorageBucket, getSupabase } from './supabase.js'

const FILE_NAME = 'store-config.json'
const STORAGE_PATH = 'settings/store-config.json'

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
  email: 'femalebazaar06@gmail.com',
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
  fromEmail: 'femalebazaar06@gmail.com',
  smtpHost: 'smtp.gmail.com',
  smtpPort: '465',
  smsProvider: 'None',
  smsSender: 'FEMALEBZ',
  facebook: 'https://www.facebook.com/profile.php?id=61593338739253',
  instagram: 'https://www.instagram.com/femalebazaar06/',
  tiktok: '',
  metaTitle: 'FemaleBazaar | Innerwear for every you',
  metaDesc: 'Shop bras, panties, and lingerie with comfort and confidence.',
}

function readFileConfig(): Partial<StoreSettings> {
  return readDataJson<Partial<StoreSettings>>(FILE_NAME, {})
}

function writeFileConfig(value: StoreSettings) {
  const { adminEmail, adminName, adminPhone, smtpHost, smtpPort, ...publicish } = value
  writeDataJson(FILE_NAME, { ...publicish, adminEmail, adminName, adminPhone, smtpHost, smtpPort })
}

function asObject(value: unknown): Partial<StoreSettings> {
  let next = value
  if (typeof next === 'string') {
    try {
      next = JSON.parse(next)
    } catch {
      return {}
    }
  }
  if (next && typeof next === 'object' && !Array.isArray(next)) {
    return next as Partial<StoreSettings>
  }
  return {}
}

function withNumbers(settings: StoreSettings): StoreSettings {
  return {
    ...settings,
    bankDiscount: Number(settings.bankDiscount || 0),
    defaultShip: Number(settings.defaultShip || 0),
    freeShipMin: Number(settings.freeShipMin || 0),
    taxRate: Number(settings.taxRate || 0),
  }
}

async function readRemoteConfig(): Promise<Partial<StoreSettings>> {
  try {
    const { data, error } = await getSupabase()
      .storage
      .from(getStorageBucket())
      .download(STORAGE_PATH)
    if (error || !data) return {}
    return asObject(JSON.parse(await data.text()))
  } catch {
    return {}
  }
}

async function writeRemoteConfig(value: StoreSettings) {
  const { error } = await getSupabase()
    .storage
    .from(getStorageBucket())
    .upload(STORAGE_PATH, Buffer.from(JSON.stringify(value)), {
      contentType: 'application/json',
      upsert: true,
    })
  if (error) throw new Error(error.message || 'Could not save settings')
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
    defaultShip: Number(settings.defaultShip || 0),
    freeShipMin: Number(settings.freeShipMin || 0),
    taxOn: settings.taxOn,
    taxRate: settings.taxRate,
    facebook: settings.facebook || defaultSettings.facebook,
    instagram: settings.instagram || defaultSettings.instagram,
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
  const remote = await readRemoteConfig()
  try {
    const row = await getSettingsRow()
    return withNumbers({
      ...defaultSettings,
      ...file,
      ...asObject(row.config),
      ...remote,
      codEnabled: row.cod_enabled !== false,
      bankEnabled: row.bank_enabled !== false,
      bankName: row.bank_name || '',
      bankAccountNumber: row.bank_account_number || '',
      bankAccountHolder: row.bank_account_holder || '',
      bankDiscount: Number(row.bank_discount || 150),
    })
  } catch {
    return withNumbers({ ...defaultSettings, ...file, ...remote })
  }
}

export async function saveStoreSettings(
  patch: Partial<StoreSettings>,
): Promise<StoreSettings> {
  const current = await loadStoreSettings()
  const next: StoreSettings = withNumbers({
    ...current,
    ...patch,
    storeCountry: 'Pakistan',
  })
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
    await writeRemoteConfig(next)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not save settings'
    console.error('Store settings storage save failed:', message)
    throw new Error(message)
  }

  try {
    await getSettingsRow()
    const updated = await getSupabase()
      .from('store_settings')
      .update({ ...payment, config: next })
      .eq('id', 1)
      .select('id')
      .single()
    if (updated.error) {
      await getSupabase().from('store_settings').update(payment).eq('id', 1)
    }
  } catch (error) {
    console.error(
      'store_settings row save failed:',
      error instanceof Error ? error.message : error,
    )
  }
  return next
}
