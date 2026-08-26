import { Router } from 'express'
import { listContactMessages } from '../lib/contact-messages.js'
import { getSupabase } from '../lib/supabase.js'

const router = Router()

function timeValue(value: unknown) {
  return value ? String(value) : new Date().toISOString()
}

router.get('/', async (_req, res) => {
  try {
    const supabase = getSupabase()
    const [ordersRes, customersRes, reviewsRes] = await Promise.all([
      supabase
        .from('orders')
        .select('id, order_number, customer_name, total, status, note, created_at')
        .order('created_at', { ascending: false })
        .limit(40),
      supabase
        .from('customers')
        .select('id, name, email, is_guest, created_at')
        .order('created_at', { ascending: false })
        .limit(40),
      supabase
        .from('product_reviews')
        .select('id, product_id, name, rating, comment, created_at')
        .order('created_at', { ascending: false })
        .limit(40),
    ])

    if (ordersRes.error) throw ordersRes.error
    if (customersRes.error) throw customersRes.error
    if (reviewsRes.error) throw reviewsRes.error

    const productIds = [
      ...new Set((reviewsRes.data || []).map((row) => String(row.product_id || '')).filter(Boolean)),
    ]
    const products = productIds.length
      ? ((await supabase.from('products').select('id, name').in('id', productIds)).data ?? [])
      : []
    const productName = new Map(products.map((item) => [item.id, item.name]))

    const orders = (ordersRes.data || []).map((row) => ({
      id: `order:${row.id}`,
      type: 'order' as const,
      title: `New order ${row.order_number}`,
      detail: `${row.customer_name || 'Customer'} · PKR ${Number(row.total || 0).toLocaleString('en-PK')}`,
      href: '/orders',
      createdAt: timeValue(row.created_at),
    }))

    const customers = (customersRes.data || []).map((row) => ({
      id: `customer:${row.id}`,
      type: 'customer' as const,
      title: `New customer ${row.name || 'Customer'}`,
      detail: row.email || '',
      href: '/customers',
      createdAt: timeValue(row.created_at),
    }))

    const users = (customersRes.data || [])
      .filter((row) => !row.is_guest)
      .map((row) => ({
        id: `user:${row.id}`,
        type: 'user' as const,
        title: `Website user ${row.name || 'Customer'}`,
        detail: row.email || '',
        href: '/customers',
        createdAt: timeValue(row.created_at),
      }))

    const reviews = (reviewsRes.data || []).map((row) => ({
      id: `review:${row.id}`,
      type: 'review' as const,
      title: `New review from ${row.name || 'Customer'}`,
      detail: `${productName.get(String(row.product_id)) || 'Product'} · ${row.rating || 5} stars`,
      href: '/reviews',
      createdAt: timeValue(row.created_at),
    }))

    const coupons = (ordersRes.data || [])
      .filter((row) => String(row.note || '').includes('Coupon:'))
      .map((row) => {
        const match = String(row.note || '').match(/Coupon:\s*([A-Z0-9-]+)/i)
        return {
          id: `coupon:${row.id}`,
          type: 'coupon' as const,
          title: `Coupon ${match?.[1] || ''} used`,
          detail: `Order ${row.order_number}`,
          href: '/coupons/usage',
          createdAt: timeValue(row.created_at),
        }
      })

    let contacts: {
      id: string
      type: 'contact'
      title: string
      detail: string
      href: string
      createdAt: string
    }[] = []
    try {
      const messages = await listContactMessages()
      contacts = messages.slice(0, 40).map((item) => ({
        id: `contact:${item.id}`,
        type: 'contact' as const,
        title: `Message from ${item.name}`,
        detail: item.subjectLabel,
        href: '/messages',
        createdAt: item.createdAt,
      }))
    } catch {
      contacts = []
    }

    const items = [...orders, ...customers, ...users, ...reviews, ...coupons, ...contacts].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )

    res.json({
      items,
      counts: {
        orders: orders.length,
        customers: customers.length,
        users: users.length,
        coupons: coupons.length,
        reviews: reviews.length,
        messages: contacts.length,
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load notifications'
    res.status(500).json({ error: message })
  }
})

export default router
