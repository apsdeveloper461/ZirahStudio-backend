import { randomUUID } from 'node:crypto'
import { readDataJson, writeDataJson } from './data-file.js'
import { getStorageBucket, getSupabase } from './supabase.js'

const FILE_NAME = 'finance.json'
const STORAGE_PATH = 'settings/finance.json'
const TZ = 'Asia/Karachi'

export type OrderProfit = {
  amount: number
  orderNumber: string
  deliveredAt: string | null
}

export type AdSpend = {
  id: string
  productId: string
  productName: string
  amount: number
  date: string
  note: string
}

export type FinanceData = {
  orderProfits: Record<string, OrderProfit>
  adsSpend: AdSpend[]
}

const emptyFinance: FinanceData = {
  orderProfits: {},
  adsSpend: [],
}

function asObject(value: unknown): Partial<FinanceData> {
  let next = value
  if (typeof next === 'string') {
    try {
      next = JSON.parse(next)
    } catch {
      return {}
    }
  }
  if (next && typeof next === 'object' && !Array.isArray(next)) {
    return next as Partial<FinanceData>
  }
  return {}
}

function asAmount(value: unknown) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n) : 0
}

function asDay(value: unknown) {
  const text = String(value || '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  return pkDay(new Date())
}

export function pkDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

function addDays(ymd: string, days: number) {
  const [year, month, day] = ymd.split('-').map(Number)
  const next = new Date(Date.UTC(year, month - 1, day + days))
  return [
    next.getUTCFullYear(),
    String(next.getUTCMonth() + 1).padStart(2, '0'),
    String(next.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

export function pkRange(date = new Date()) {
  const today = pkDay(date)
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    weekday: 'short',
  }).format(date)
  const fromMonday = ({ Sun: 6, Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5 } as Record<
    string,
    number
  >)[weekday] ?? 0
  const weekStart = addDays(today, -fromMonday)
  const monthStart = `${today.slice(0, 7)}-01`
  return { today, weekStart, monthStart }
}

function normalize(raw: Partial<FinanceData>): FinanceData {
  const orderProfits: Record<string, OrderProfit> = {}
  const source =
    raw.orderProfits && typeof raw.orderProfits === 'object' ? raw.orderProfits : {}
  for (const [id, row] of Object.entries(source)) {
    if (!id) continue
    if (typeof row === 'number') {
      orderProfits[id] = { amount: asAmount(row), orderNumber: '', deliveredAt: null }
      continue
    }
    if (!row || typeof row !== 'object') continue
    const item = row as Partial<OrderProfit>
    orderProfits[id] = {
      amount: asAmount(item.amount),
      orderNumber: String(item.orderNumber || ''),
      deliveredAt: item.deliveredAt ? String(item.deliveredAt) : null,
    }
  }
  const adsSpend = Array.isArray(raw.adsSpend)
    ? raw.adsSpend
        .map((row) => {
          if (!row || typeof row !== 'object') return null
          const item = row as Partial<AdSpend>
          return {
            id: String(item.id || randomUUID()),
            productId: String(item.productId || ''),
            productName: String(item.productName || 'General ads').trim() || 'General ads',
            amount: Math.max(0, asAmount(item.amount)),
            date: asDay(item.date),
            note: String(item.note || '').trim(),
          }
        })
        .filter((item): item is AdSpend => Boolean(item))
    : []
  return { orderProfits, adsSpend }
}

async function readRemote(): Promise<Partial<FinanceData>> {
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

async function writeRemote(value: FinanceData) {
  const { error } = await getSupabase()
    .storage
    .from(getStorageBucket())
    .upload(STORAGE_PATH, Buffer.from(JSON.stringify(value)), {
      contentType: 'application/json',
      upsert: true,
    })
  if (error) throw new Error(error.message || 'Could not save finance data')
}

export async function loadFinance(): Promise<FinanceData> {
  const file = readDataJson<Partial<FinanceData>>(FILE_NAME, {})
  const remote = await readRemote()
  return normalize({
    ...file,
    ...remote,
    orderProfits: { ...(file.orderProfits || {}), ...(remote.orderProfits || {}) },
    adsSpend: remote.adsSpend?.length ? remote.adsSpend : file.adsSpend,
  })
}

export async function saveFinance(next: FinanceData): Promise<FinanceData> {
  const value = normalize(next)
  writeDataJson(FILE_NAME, value)
  await writeRemote(value)
  return value
}

export async function setOrderProfit(params: {
  orderId: string
  orderNumber: string
  amount: number
  delivered?: boolean
}) {
  const finance = await loadFinance()
  const current = finance.orderProfits[params.orderId] || {
    amount: 0,
    orderNumber: params.orderNumber,
    deliveredAt: null,
  }
  finance.orderProfits[params.orderId] = {
    amount: asAmount(params.amount),
    orderNumber: params.orderNumber || current.orderNumber,
    deliveredAt:
      params.delivered === true
        ? current.deliveredAt || new Date().toISOString()
        : params.delivered === false
          ? null
          : current.deliveredAt,
  }
  return saveFinance(finance)
}

export async function markOrderDelivered(orderId: string, orderNumber: string, delivered: boolean) {
  const finance = await loadFinance()
  const current = finance.orderProfits[orderId]
  if (!current && !delivered) return finance
  finance.orderProfits[orderId] = {
    amount: current?.amount || 0,
    orderNumber: orderNumber || current?.orderNumber || '',
    deliveredAt: delivered
      ? current?.deliveredAt || new Date().toISOString()
      : null,
  }
  return saveFinance(finance)
}

export async function addAdSpend(input: {
  productId?: string
  productName?: string
  amount: number
  date?: string
  note?: string
}) {
  const finance = await loadFinance()
  const item: AdSpend = {
    id: randomUUID(),
    productId: String(input.productId || '').trim(),
    productName: String(input.productName || 'General ads').trim() || 'General ads',
    amount: Math.max(0, asAmount(input.amount)),
    date: asDay(input.date),
    note: String(input.note || '').trim(),
  }
  if (!item.amount) throw new Error('Enter ads spend amount')
  finance.adsSpend.unshift(item)
  await saveFinance(finance)
  return item
}

export async function deleteAdSpend(id: string) {
  const finance = await loadFinance()
  finance.adsSpend = finance.adsSpend.filter((item) => item.id !== id)
  await saveFinance(finance)
}

export type PeriodTotals = {
  profit: number
  ads: number
  net: number
}

export function summarizeFinance(
  finance: FinanceData,
  orders: { id: string; status: string; orderNumber?: string; createdAt?: string }[],
) {
  const { today, weekStart, monthStart } = pkRange()
  const delivered = new Map(
    orders
      .filter((order) => String(order.status || '') === 'Delivered')
      .map((order) => [order.id, order]),
  )

  const profitRows = Object.entries(finance.orderProfits)
    .map(([orderId, row]) => {
      const order = delivered.get(orderId)
      if (!order || !row.amount) return null
      const when = row.deliveredAt || order.createdAt || new Date().toISOString()
      const day = pkDay(new Date(when))
      return {
        orderId,
        orderNumber: row.orderNumber || order.orderNumber || '',
        amount: row.amount,
        day,
      }
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row))

  function inRange(day: string, startDay: string | null, kind: 'week' | 'month' | 'all') {
    if (!startDay) return true
    if (kind === 'month') return day.startsWith(startDay.slice(0, 7))
    return day >= startDay && day <= today
  }

  function bucket(startDay: string | null, kind: 'week' | 'month' | 'all'): PeriodTotals {
    const profit = profitRows
      .filter((row) => inRange(row.day, startDay, kind))
      .reduce((sum, row) => sum + row.amount, 0)
    const ads = finance.adsSpend
      .filter((row) => inRange(row.date, startDay, kind))
      .reduce((sum, row) => sum + row.amount, 0)
    return { profit, ads, net: profit - ads }
  }

  const dailySeries = Array.from({ length: 14 }, (_, index) => {
    const day = addDays(today, index - 13)
    const profit = profitRows
      .filter((row) => row.day === day)
      .reduce((sum, row) => sum + row.amount, 0)
    const ads = finance.adsSpend
      .filter((row) => row.date === day)
      .reduce((sum, row) => sum + row.amount, 0)
    return { day, profit, ads }
  })

  const byProduct = new Map<string, { productId: string; productName: string; amount: number }>()
  for (const row of finance.adsSpend) {
    const key = row.productId || row.productName
    const current = byProduct.get(key) || {
      productId: row.productId,
      productName: row.productName,
      amount: 0,
    }
    current.amount += row.amount
    byProduct.set(key, current)
  }

  const todayProfit = profitRows
    .filter((row) => row.day === today)
    .reduce((sum, row) => sum + row.amount, 0)
  const todayAds = finance.adsSpend
    .filter((row) => row.date === today)
    .reduce((sum, row) => sum + row.amount, 0)

  return {
    today: { profit: todayProfit, ads: todayAds, net: todayProfit - todayAds },
    week: bucket(weekStart, 'week'),
    month: bucket(monthStart, 'month'),
    all: bucket(null, 'all'),
    dailySeries,
    deliveredProfits: profitRows
      .sort((a, b) => (a.day < b.day ? 1 : -1))
      .slice(0, 40),
    adsByProduct: [...byProduct.values()].sort((a, b) => b.amount - a.amount),
    adsSpend: finance.adsSpend,
    orderProfits: finance.orderProfits,
  }
}
