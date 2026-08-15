import { Router } from 'express'
import { getSupabase } from '../lib/supabase.ts'

const router = Router()
const TONES = ['#fce7f3', '#ffedd5', '#ede9fe', '#dcfce7', '#e0f2fe']

function formatDate(value?: string | null) {
  if (!value) return 'No expiry'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function saleStatus(active: boolean, start?: string | null, end?: string | null) {
  const today = new Date().toISOString().slice(0, 10)
  const startDay = start ? String(start).slice(0, 10) : ''
  const endDay = end ? String(end).slice(0, 10) : ''
  if (endDay && endDay < today) return 'Expired'
  if (startDay && startDay > today) return 'Scheduled'
  if (!active) return 'Expired'
  return 'Active'
}

function mapType(type: string) {
  if (type === 'Fixed Amount') return 'Fixed Amount'
  return 'Percentage'
}

function valueLabel(type: string, value: number) {
  if (type === 'Free Shipping') return 'Free Shipping'
  if (type === 'Fixed Amount') return `Rs. ${Number(value || 0).toLocaleString('en-PK')} OFF`
  return `${Number(value || 0)}% OFF`
}

function couponFromNote(note: unknown) {
  const match = String(note || '').match(/Coupon:\s*([A-Z0-9-]+)/i)
  return match?.[1]?.toUpperCase() || ''
}

router.get('/', async (_req, res) => {
  try {
    const supabase = getSupabase()
    const [couponsRes, ordersRes, productsRes, settingsRes] = await Promise.all([
      supabase.from('coupons').select('*').order('created_at', { ascending: false }),
      supabase
        .from('orders')
        .select('id, order_number, total, discount, note, payment_method, created_at, status')
        .order('created_at', { ascending: false }),
      supabase
        .from('products')
        .select('id, name, price, sale_price, sold_count, status, category_id')
        .not('sale_price', 'is', null)
        .order('created_at', { ascending: false }),
      supabase.from('store_settings').select('bank_enabled, bank_discount').eq('id', 1).maybeSingle(),
    ])

    if (couponsRes.error) throw couponsRes.error
    if (ordersRes.error) throw ordersRes.error

    const orders = ordersRes.data || []
    const coupons = couponsRes.data || []
    const products = productsRes.error ? [] : productsRes.data || []

    const statsByCode = new Map<
      string,
      { used: number; orders: number; revenue: number; discountGiven: number }
    >()
    let bankOrders = 0
    let bankRevenue = 0
    let bankDiscount = 0

    for (const order of orders) {
      if (order.status === 'Cancelled' || order.status === 'Refunded') continue
      const code = couponFromNote(order.note)
      const discount = Number(order.discount || 0)
      const total = Number(order.total || 0)
      if (code) {
        const current = statsByCode.get(code) || {
          used: 0,
          orders: 0,
          revenue: 0,
          discountGiven: 0,
        }
        current.used += 1
        current.orders += 1
        current.revenue += total
        current.discountGiven += discount
        statsByCode.set(code, current)
      }
      const pay = String(order.payment_method || '').toLowerCase()
      if ((pay.includes('bank') || pay.includes('transfer')) && discount > 0) {
        bankOrders += 1
        bankRevenue += total
        bankDiscount += discount
      }
    }

    const items = coupons.map((row, index) => {
      const code = String(row.code || '').toUpperCase()
      const stats = statsByCode.get(code) || {
        used: Number(row.used || 0),
        orders: Number(row.used || 0),
        revenue: 0,
        discountGiven: 0,
      }
      const type = mapType(String(row.discount_type || 'Percentage'))
      return {
        id: row.id,
        code: row.code,
        source: 'coupon',
        name: row.event_name || row.code,
        description: row.description || `Coupon ${row.code}`,
        type,
        valueLabel: valueLabel(String(row.discount_type || type), Number(row.discount_value || 0)),
        value: Number(row.discount_value || 0),
        appliesTo: row.applies_to === 'selected' ? 'Selected Products' : 'All Products',
        status: saleStatus(Boolean(row.active), row.start_date, row.end_date),
        startDate: formatDate(row.start_date),
        endDate: row.end_date ? formatDate(row.end_date) : 'No expiry',
        startRaw: row.start_date || '',
        endRaw: row.end_date || '',
        noExpiry: !row.end_date,
        used: stats.used,
        usageLimit: row.usage_limit,
        minOrder: row.min_order == null ? undefined : Number(row.min_order),
        orders: stats.orders,
        revenue: stats.revenue,
        discountGiven: stats.discountGiven,
        tone: TONES[index % TONES.length],
      }
    })

    for (const product of products) {
      const price = Number(product.price || 0)
      const salePrice = Number(product.sale_price || 0)
      if (!salePrice || salePrice >= price) continue
      const sold = Number(product.sold_count || 0)
      const off = price - salePrice
      items.push({
        id: `product:${product.id}`,
        code: '',
        source: 'product',
        name: product.name,
        description: 'Product sale price',
        type: 'Fixed Amount',
        valueLabel: `Rs. ${off.toLocaleString('en-PK')} OFF`,
        value: off,
        appliesTo: product.name,
        status: String(product.status || '') === 'draft' ? 'Scheduled' : 'Active',
        startDate: 'Live',
        endDate: 'No expiry',
        startRaw: '',
        endRaw: '',
        noExpiry: true,
        used: sold,
        usageLimit: null,
        minOrder: undefined,
        orders: sold,
        revenue: sold * salePrice,
        discountGiven: sold * off,
        tone: '#ffedd5',
      })
    }

    const settings = settingsRes.data
    if (settings?.bank_enabled && Number(settings.bank_discount || 0) > 0) {
      items.push({
        id: 'bank-transfer',
        code: '',
        source: 'bank',
        name: 'Bank Transfer Discount',
        description: 'Auto discount on bank transfer orders',
        type: 'Fixed Amount',
        valueLabel: `Rs. ${Number(settings.bank_discount).toLocaleString('en-PK')} OFF`,
        value: Number(settings.bank_discount),
        appliesTo: 'Bank transfer orders',
        status: 'Active',
        startDate: 'Live',
        endDate: 'No expiry',
        startRaw: '',
        endRaw: '',
        noExpiry: true,
        used: bankOrders,
        usageLimit: null,
        minOrder: undefined,
        orders: bankOrders,
        revenue: bankRevenue,
        discountGiven: bankDiscount,
        tone: '#ede9fe',
      })
    }

    const activity = orders
      .filter((order) => Number(order.discount || 0) > 0)
      .slice(0, 6)
      .map((order) => ({
        title: `Order ${order.order_number}`,
        detail: `${couponFromNote(order.note) || 'Discount'} · Rs. ${Number(order.discount || 0).toLocaleString('en-PK')}`,
        date: formatDate(order.created_at),
      }))

    res.json({ items, activity })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load sales'
    res.status(500).json({ error: message })
  }
})

export default router
