import { Router } from 'express'
import { getCustomerFromRequest } from '../lib/customer.js'
import {
  customerPurchasedProduct,
  customerReviewedProduct,
  loadCustomerOrders,
  loadOrderItems,
  orderTimeline,
} from '../lib/purchases.js'
import { getSupabase } from '../lib/supabase.js'

const router = Router()

function asNumber(value: unknown, fallback = 0) {
  const next = Number(value)
  return Number.isFinite(next) ? next : fallback
}

router.get('/dashboard', async (req, res) => {
  try {
    const customer = await getCustomerFromRequest(req)
    if (!customer) {
      res.status(401).json({ error: 'Please login' })
      return
    }

    const supabase = getSupabase()
    const orders = await loadCustomerOrders(customer)
    const itemsMap = await loadOrderItems(orders.map((row) => String(row.id)))
    const productIds = [
      ...new Set(
        [...itemsMap.values()]
          .flat()
          .map((item) => String(item.product_id || ''))
          .filter(Boolean),
      ),
    ]

    const products = productIds.length
      ? ((
          await supabase
            .from('products')
            .select('id, slug, name, image_url')
            .in('id', productIds)
        ).data ?? [])
      : []
    const productById = new Map(products.map((item) => [item.id, item]))

    const reviews = productIds.length
      ? ((
          await supabase
            .from('product_reviews')
            .select('product_id, name, rating, comment, created_at')
            .in('product_id', productIds)
        ).data ?? [])
      : []
    const myReviewIds = new Set(
      reviews
        .filter((row) => row.name === customer.name || row.name === customer.email)
        .map((row) => String(row.product_id)),
    )

    const mappedOrders = orders.map((row) => {
      const items = (itemsMap.get(String(row.id)) || []).map((item) => {
        const product = productById.get(String(item.product_id || ''))
        return {
          id: item.id,
          productId: item.product_id,
          slug: product?.slug || '',
          name: item.name,
          image: item.image || product?.image_url || '',
          size: item.size || '',
          color: item.color || '',
          price: asNumber(item.price),
          qty: asNumber(item.qty, 1),
        }
      })
      return {
        id: row.id,
        orderNumber: row.order_number,
        status: row.status,
        paymentMethod: row.payment_method,
        paymentStatus: row.payment_status,
        subtotal: asNumber(row.subtotal),
        shipping: asNumber(row.shipping),
        discount: asNumber(row.discount),
        total: asNumber(row.total),
        trackingNumber: row.tracking_number || '',
        courier: row.courier || '',
        createdAt: row.created_at,
        timeline: orderTimeline(String(row.status || 'New'), String(row.created_at)),
        items,
      }
    })

    const purchased = productIds.map((id) => {
      const product = productById.get(id)
      const related = mappedOrders.filter((order) =>
        order.items.some((item) => item.productId === id),
      )
      const latest = related[0]
      return {
        productId: id,
        slug: product?.slug || '',
        name: product?.name || latest?.items.find((item) => item.productId === id)?.name || 'Product',
        image:
          product?.image_url ||
          latest?.items.find((item) => item.productId === id)?.image ||
          '',
        reviewed: myReviewIds.has(id),
        lastOrderNumber: latest?.orderNumber || '',
        lastStatus: latest?.status || '',
        lastOrderDate: latest?.createdAt || '',
      }
    })

    const newsletter = await supabase
      .from('newsletter_subscribers')
      .select('coupon_code, created_at')
      .eq('email', customer.email)
      .maybeSingle()

    const assignedLinks = await supabase
      .from('coupon_customers')
      .select('coupon_id')
      .eq('customer_id', customer.id)
    const assignedIds = (assignedLinks.data || []).map((row) => String(row.coupon_id))
    const assignedCoupons = assignedIds.length
      ? ((
          await supabase
            .from('coupons')
            .select('id, code, event_name, discount_type, discount_value, created_at')
            .in('id', assignedIds)
        ).data ?? [])
      : []

    const coupons = [
      ...(newsletter.data?.coupon_code
        ? [
            {
              code: String(newsletter.data.coupon_code),
              name: 'Newsletter 10% off',
              type: 'Percentage',
              value: 10,
              source: 'newsletter',
              used: false,
              date: newsletter.data.created_at,
            },
          ]
        : []),
      ...assignedCoupons.map((row) => ({
        code: row.code,
        name: row.event_name || row.code,
        type: row.discount_type,
        value: asNumber(row.discount_value),
        source: 'assigned',
        used: false,
        date: row.created_at,
      })),
    ]

    res.json({
      customer: {
        id: customer.id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
      },
      stats: {
        orders: mappedOrders.length,
        products: purchased.length,
        coupons: coupons.length,
        pendingReviews: purchased.filter((item) => !item.reviewed).length,
      },
      orders: mappedOrders,
      coupons,
      products: purchased,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load dashboard'
    res.status(500).json({ error: message })
  }
})

router.get('/review-status', async (req, res) => {
  try {
    const customer = await getCustomerFromRequest(req)
    if (!customer) {
      res.json({ loggedIn: false, purchased: false, reviewed: false })
      return
    }

    const idOrSlug = String(req.query.productId || req.query.id || '')
    if (!idOrSlug) {
      res.status(400).json({ error: 'Product is required' })
      return
    }

    const supabase = getSupabase()
    const uuidLike = /^[0-9a-f-]{36}$/i.test(idOrSlug)
    const found = uuidLike
      ? await supabase.from('products').select('id').eq('id', idOrSlug).maybeSingle()
      : await supabase.from('products').select('id').eq('slug', idOrSlug).maybeSingle()
    const productId = found.data?.id
    if (!productId) {
      res.json({ loggedIn: true, purchased: false, reviewed: false })
      return
    }

    const [purchased, reviewed] = await Promise.all([
      customerPurchasedProduct(customer, productId),
      customerReviewedProduct(customer, productId),
    ])
    res.json({ loggedIn: true, purchased, reviewed })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not check review'
    res.status(500).json({ error: message })
  }
})

export default router
