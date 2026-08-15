import { getSupabase } from './supabase.js'
import type { Customer } from './customer.js'

const BLOCKED = new Set(['Cancelled', 'Refunded'])
export const TRACK_STEPS = [
  'New',
  'Processing',
  'Shipped',
  'Out for Delivery',
  'Delivered',
] as const

export async function loadCustomerOrders(customer: Customer) {
  const { data, error } = await getSupabase()
    .from('orders')
    .select('*')
    .or(`customer_id.eq.${customer.id},email.eq.${customer.email}`)
    .order('created_at', { ascending: false })

  if (error) throw error
  return data || []
}

export async function loadOrderItems(orderIds: string[]) {
  const map = new Map<string, Record<string, unknown>[]>()
  if (!orderIds.length) return map

  const { data, error } = await getSupabase()
    .from('order_items')
    .select('*')
    .in('order_id', orderIds)
  if (error) throw error

  for (const item of data || []) {
    const list = map.get(item.order_id) || []
    list.push(item)
    map.set(item.order_id, list)
  }
  return map
}

export function orderTimeline(status: string, createdAt: string) {
  if (status === 'Cancelled' || status === 'Refunded') {
    return [
      { status: 'New', at: createdAt, done: true, current: false },
      { status, at: createdAt, done: true, current: true },
    ]
  }

  const index = TRACK_STEPS.indexOf(status as (typeof TRACK_STEPS)[number])
  const currentIndex = index >= 0 ? index : 0
  return TRACK_STEPS.map((step, i) => ({
    status: step,
    at: i === 0 || i <= currentIndex ? createdAt : null,
    done: i <= currentIndex,
    current: i === currentIndex,
  }))
}

export async function customerPurchasedProduct(customer: Customer, productId: string) {
  const orders = await loadCustomerOrders(customer)
  const valid = orders.filter((row) => !BLOCKED.has(String(row.status || '')))
  const itemsMap = await loadOrderItems(valid.map((row) => String(row.id)))
  for (const items of itemsMap.values()) {
    if (items.some((item) => String(item.product_id || '') === productId)) return true
  }
  return false
}

export async function customerReviewedProduct(customer: Customer, productId: string) {
  const { data, error } = await getSupabase()
    .from('product_reviews')
    .select('id, name')
    .eq('product_id', productId)
  if (error) throw error
  return (data || []).some(
    (row) => row.name === customer.name || row.name === customer.email,
  )
}
