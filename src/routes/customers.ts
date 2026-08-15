import { Router } from 'express'
import { getSupabase } from '../lib/supabase.js'

const router = Router()

function couponFromNote(note: unknown) {
  const match = String(note || '').match(/Coupon:\s*([A-Z0-9-]+)/i)
  return match?.[1] || ''
}

function paymentLabel(value: unknown) {
  const v = String(value || '').toLowerCase()
  if (v.includes('jazz')) return 'JazzCash'
  if (v.includes('easy')) return 'EasyPaisa'
  if (v.includes('card') || v.includes('bank')) return 'Card'
  return 'COD'
}

router.get('/', async (_req, res) => {
  try {
    const supabase = getSupabase()
    const [customersRes, ordersRes, reviewsRes] = await Promise.all([
      supabase
        .from('customers')
        .select('id, name, email, phone, is_guest, created_at')
        .order('created_at', { ascending: false }),
      supabase
        .from('orders')
        .select(
          'id, order_number, customer_id, customer_name, email, phone, address, city, payment_method, status, total, note, created_at',
        )
        .order('created_at', { ascending: false }),
      supabase
        .from('product_reviews')
        .select('id, product_id, name, rating, comment, created_at')
        .order('created_at', { ascending: false }),
    ])

    if (customersRes.error) throw customersRes.error
    if (ordersRes.error) throw ordersRes.error
    if (reviewsRes.error) throw reviewsRes.error

    const orders = ordersRes.data || []
    const orderIds = orders.map((row) => row.id)
    const items = orderIds.length
      ? ((
          await supabase
            .from('order_items')
            .select('order_id, product_id, name, qty')
            .in('order_id', orderIds)
        ).data ?? [])
      : []

    const productIds = [
      ...new Set(
        [
          ...items.map((item) => String(item.product_id || '')),
          ...(reviewsRes.data || []).map((row) => String(row.product_id || '')),
        ].filter(Boolean),
      ),
    ]
    const products = productIds.length
      ? ((
          await supabase
            .from('products')
            .select('id, name, category_id')
            .in('id', productIds)
        ).data ?? [])
      : []
    const categoryIds = [
      ...new Set(products.map((row) => String(row.category_id || '')).filter(Boolean)),
    ]
    const categories = categoryIds.length
      ? ((
          await supabase.from('categories').select('id, name').in('id', categoryIds)
        ).data ?? [])
      : []

    const productName = new Map(products.map((row) => [row.id, row.name]))
    const productCategory = new Map(
      products.map((row) => [row.id, String(row.category_id || '')]),
    )
    const categoryName = new Map(categories.map((row) => [row.id, row.name]))
    const itemsByOrder = new Map<string, typeof items>()
    for (const item of items) {
      const list = itemsByOrder.get(item.order_id) || []
      list.push(item)
      itemsByOrder.set(item.order_id, list)
    }

    const ordersByCustomer = new Map<string, typeof orders>()
    const ordersByEmail = new Map<string, typeof orders>()
    for (const row of orders) {
      if (row.customer_id) {
        const list = ordersByCustomer.get(row.customer_id) || []
        list.push(row)
        ordersByCustomer.set(row.customer_id, list)
      }
      if (row.email) {
        const key = String(row.email).toLowerCase()
        const list = ordersByEmail.get(key) || []
        list.push(row)
        ordersByEmail.set(key, list)
      }
    }

    res.json({
      items: (customersRes.data || []).map((row) => {
        const emailKey = String(row.email || '').toLowerCase()
        const customerOrders =
          ordersByCustomer.get(row.id) || ordersByEmail.get(emailKey) || []
        const mappedOrders = customerOrders.map((order) => {
          const orderItems = itemsByOrder.get(order.id) || []
          return {
            id: order.id,
            orderNumber: order.order_number,
            date: order.created_at,
            status: order.status,
            total: Number(order.total || 0),
            payment: paymentLabel(order.payment_method),
            items: orderItems.map((item) => item.name).filter(Boolean).join(', ') || '—',
            coupon: couponFromNote(order.note),
            address: order.address || '',
            city: order.city || '',
            productIds: orderItems
              .map((item) => String(item.product_id || ''))
              .filter(Boolean),
          }
        })
        const latest = mappedOrders[0]
        const reviews = (reviewsRes.data || [])
          .filter(
            (review) =>
              review.name === row.name ||
              String(review.name || '').toLowerCase() === emailKey,
          )
          .map((review) => ({
            product:
              productName.get(String(review.product_id)) || 'Product',
            productId: review.product_id,
            rating: Number(review.rating || 5),
            date: review.created_at,
            comment: review.comment || '',
          }))

        const purchased: { productId: string; name: string; orderId: string; date: string }[] =
          []
        const seen = new Set<string>()
        for (const order of mappedOrders) {
          if (order.status === 'Cancelled' || order.status === 'Refunded') continue
          for (const productId of order.productIds) {
            if (seen.has(productId)) continue
            seen.add(productId)
            purchased.push({
              productId,
              name: productName.get(productId) || 'Product',
              orderId: order.orderNumber,
              date: order.date,
            })
          }
        }

        const reviewedIds = new Set(
          reviews.map((review) => String(review.productId || '')).filter(Boolean),
        )
        const pendingReviews = purchased
          .filter((item) => !reviewedIds.has(item.productId))
          .map((item) => ({
            product: item.name,
            purchasedOn: item.date,
            orderId: item.orderId,
          }))

        const categoryCounts = new Map<string, number>()
        for (const item of purchased) {
          const name =
            categoryName.get(productCategory.get(item.productId) || '') || 'Other'
          categoryCounts.set(name, (categoryCounts.get(name) || 0) + 1)
        }

        return {
          id: row.id,
          name: row.name || 'Customer',
          email: row.email,
          phone: row.phone || '',
          isGuest: Boolean(row.is_guest),
          createdAt: row.created_at,
          address: latest?.address || '',
          city: latest?.city || '',
          orders: mappedOrders,
          reviews,
          pendingReviews,
          categories: [...categoryCounts.entries()].map(([name, count]) => ({
            name,
            count,
          })),
        }
      }),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load customers'
    res.status(500).json({ error: message })
  }
})

export default router
