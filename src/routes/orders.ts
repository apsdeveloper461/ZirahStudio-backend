import { Router } from 'express'
import { getCustomerFromRequest } from '../lib/customer.js'
import { sendAdminOrderEmail, sendOrderConfirmationEmail } from '../lib/order-email.js'
import { hashPassword, lastSixDigits } from '../lib/password.js'
import { getSupabase } from '../lib/supabase.js'
import { loadStoreSettings } from '../lib/store-settings.js'
import { loadFinance, markOrderDelivered, setOrderProfit } from '../lib/finance.js'

const router = Router()
const SHIPPING_FEE = 250
const FREE_SHIPPING_OVER = 5000

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  )
}

function makeOrderNumber() {
  const n = Math.floor(10000 + Math.random() * 90000)
  return `FBZ-${n}`
}

function mapOrder(
  row: Record<string, unknown>,
  items: Record<string, unknown>[] = [],
  profit = 0,
) {
  return {
    id: row.id,
    orderNumber: row.order_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    email: row.email,
    phone: row.phone,
    address: row.address,
    city: row.city,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    paymentVerified: Boolean(row.payment_verified),
    status: row.status,
    subtotal: Number(row.subtotal || 0),
    shipping: Number(row.shipping || 0),
    discount: Number(row.discount || 0),
    total: Number(row.total || 0),
    payerName: row.payer_name || '',
    transactionId: row.transaction_id || '',
    screenshotUrl: row.screenshot_url || '',
    verifyBy: row.verify_by,
    verifiedAt: row.verified_at,
    note: row.note || '',
    trackingNumber: row.tracking_number || '',
    courier: row.courier || '',
    createdAt: row.created_at,
    profit: Number(profit || 0),
    items: items.map((item) => ({
      id: String(item.id || ''),
      productId: String(item.product_id || ''),
      name: String(item.name || ''),
      image: String(item.image || ''),
      size: String(item.size || ''),
      color: String(item.color || ''),
      price: Number(item.price || 0),
      qty: Number(item.qty || 1),
      dropshipUrl: String(item.dropship_url || ''),
    })),
  }
}

function profitOf(finance: Awaited<ReturnType<typeof loadFinance>>, orderId: string) {
  return finance.orderProfits[orderId]?.amount || 0
}

async function loadOrderItems(orderIds: string[]) {
  if (!orderIds.length) return new Map<string, Record<string, unknown>[]>()
  const { data, error } = await getSupabase()
    .from('order_items')
    .select('*')
    .in('order_id', orderIds)
  if (error) throw error
  const map = new Map<string, Record<string, unknown>[]>()
  for (const item of data || []) {
    const list = map.get(item.order_id) || []
    list.push(item)
    map.set(item.order_id, list)
  }
  return map
}

function readDropshipUrl(sizes: unknown) {
  if (!sizes || typeof sizes !== 'object' || Array.isArray(sizes)) return ''
  return String((sizes as { dropship_url?: unknown }).dropship_url || '').trim()
}

async function attachDropship(items: Record<string, unknown>[]) {
  const ids = [
    ...new Set(items.map((item) => String(item.product_id || '')).filter(Boolean)),
  ]
  if (!ids.length) return items
  const { data } = await getSupabase().from('products').select('id, sizes').in('id', ids)
  const urls = new Map<string, string>()
  for (const row of data || []) {
    const url = readDropshipUrl((row as { sizes?: unknown }).sizes)
    if (url) urls.set(String((row as { id: string }).id), url)
  }
  return items.map((item) => ({
    ...item,
    dropship_url: urls.get(String(item.product_id || '')) || '',
  }))
}

async function loadAdminOrderItems(orderIds: string[]) {
  const map = await loadOrderItems(orderIds)
  const withLinks = await attachDropship([...map.values()].flat())
  const byId = new Map<string, Record<string, unknown>[]>()
  for (const item of withLinks) {
    const orderId = String(item.order_id || '')
    const list = byId.get(orderId) || []
    list.push(item)
    byId.set(orderId, list)
  }
  return byId
}

router.get('/', async (_req, res) => {
  try {
    const { data, error } = await getSupabase()
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) throw error
    const itemsMap = await loadAdminOrderItems((data || []).map((row) => row.id))
    const finance = await loadFinance().catch(() => ({ orderProfits: {}, adsSpend: [] }))
    res.json({
      items: (data || []).map((row) =>
        mapOrder(row, itemsMap.get(row.id) || [], profitOf(finance, row.id)),
      ),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load orders'
    res.status(500).json({ error: message })
  }
})

router.get('/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '')
    const supabase = getSupabase()
    const query = supabase.from('orders').select('*')
    const { data, error } = isUuid(id)
      ? await query.eq('id', id).maybeSingle()
      : await query.eq('order_number', id).maybeSingle()
    if (error) throw error
    if (!data) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    const itemsMap = await loadOrderItems([data.id])
    const finance = await loadFinance().catch(() => ({ orderProfits: {}, adsSpend: [] }))
    res.json({ item: mapOrder(data, itemsMap.get(data.id) || [], profitOf(finance, data.id)) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load order'
    res.status(500).json({ error: message })
  }
})

router.post('/', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim()
    const email = String(req.body?.email || '').trim().toLowerCase()
    const phone = String(req.body?.phone || '').trim()
    const address = String(req.body?.address || '').trim()
    const city = String(req.body?.city || '').trim()
    const note = String(req.body?.note || '').trim()
    const paymentMethod = String(req.body?.paymentMethod || req.body?.payment_method || '')
    const payerName = String(req.body?.payerName || req.body?.payer_name || '').trim()
    const transactionId = String(req.body?.transactionId || req.body?.transaction_id || '').trim()
    const screenshotUrl = String(req.body?.screenshotUrl || req.body?.screenshot_url || '').trim()
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : []

    if (!name) {
      res.status(400).json({ error: 'Enter your name' })
      return
    }
    if (!isEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email' })
      return
    }
    const phoneDigits = phone.replace(/\D/g, '')
    if (phoneDigits.length < 11) {
      res.status(400).json({ error: 'Enter a valid mobile number' })
      return
    }
    if (!address || !city) {
      res.status(400).json({ error: 'Enter your address and city' })
      return
    }
    if (!rawItems.length) {
      res.status(400).json({ error: 'Your cart is empty' })
      return
    }
    if (paymentMethod !== 'COD' && paymentMethod !== 'Bank Transfer') {
      res.status(400).json({ error: 'Choose COD or Bank Transfer' })
      return
    }

    const supabase = getSupabase()
    const store = await loadStoreSettings()
    const bankOff = store.bankDiscount
    const codEnabled = store.codEnabled
    const bankEnabled = store.bankEnabled

    if (paymentMethod === 'COD' && !codEnabled) {
      res.status(400).json({ error: 'Cash on Delivery is not available' })
      return
    }
    if (paymentMethod === 'Bank Transfer' && !bankEnabled) {
      res.status(400).json({ error: 'Bank Transfer is not available' })
      return
    }
    if (paymentMethod === 'Bank Transfer') {
      if (!payerName || !transactionId || !screenshotUrl) {
        res.status(400).json({
          error: 'Add account holder name, transaction ID, and payment screenshot',
        })
        return
      }
    }

    const productIds = rawItems
      .map((item: { productId?: string; product_id?: string }) =>
        String(item.productId || item.product_id || ''),
      )
      .filter(Boolean)
    const slugs = rawItems
      .map((item: { slug?: string }) => String(item.slug || ''))
      .filter(Boolean)

    const productsById = new Map<string, Record<string, unknown>>()
    if (productIds.length) {
      const { data } = await supabase
        .from('products')
        .select('id, slug, name, image_url, price, sale_price')
        .in('id', productIds)
      for (const row of data || []) productsById.set(row.id, row)
    }
    if (slugs.length) {
      const { data } = await supabase
        .from('products')
        .select('id, slug, name, image_url, price, sale_price')
        .in('slug', slugs)
      for (const row of data || []) {
        productsById.set(row.id, row)
        productsById.set(row.slug, row)
      }
    }

    const items = rawItems.map(
      (item: {
        productId?: string
        product_id?: string
        slug?: string
        name?: string
        image?: string
        price?: number
        qty?: number
        size?: string
        color?: string
      }) => {
        const key = String(item.productId || item.product_id || item.slug || '')
        const product = productsById.get(key)
        const price = product
          ? Number(product.sale_price || product.price || 0)
          : Number(item.price || 0)
        return {
          product_id: String(product?.id || item.productId || item.product_id || ''),
          name: String(product?.name || item.name || 'Product'),
          image: String(product?.image_url || item.image || ''),
          size: String(item.size || ''),
          color: String(item.color || ''),
          price,
          qty: Math.max(1, Number(item.qty || 1)),
        }
      },
    )

    const couponCode = String(req.body?.couponCode || req.body?.coupon_code || '').trim().toUpperCase()
    const transferredAmount = Number(req.body?.transferredAmount || req.body?.transferred_amount || 0)

    const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0)
    let shipping = subtotal >= store.freeShipMin || subtotal === 0 ? 0 : store.defaultShip
    let bankDiscount = paymentMethod === 'Bank Transfer' ? bankOff : 0
    let couponDiscount = 0
    let couponId: string | null = null
    let appliedCode = ''

    if (couponCode) {
      const quote = await quoteCoupon({
        code: couponCode,
        email,
        customerId: (await getCustomerFromRequest(req))?.id || null,
        items: items.map((item) => ({
          productId: item.product_id,
          price: item.price,
          qty: item.qty,
        })),
        subtotal,
      })
      couponDiscount = quote.discount
      couponId = quote.couponId
      appliedCode = quote.code
      if (quote.freeShipping) shipping = 0
    }

    const discount = bankDiscount + couponDiscount
    const tax = store.taxOn ? Math.round((subtotal * store.taxRate) / 100) : 0
    const total = Math.max(0, subtotal + shipping + tax - discount)

    if (paymentMethod === 'Bank Transfer') {
      if (!Number.isFinite(transferredAmount) || transferredAmount <= 0) {
        res.status(400).json({ error: 'Enter how much amount you transferred' })
        return
      }
      if (Math.round(transferredAmount) !== Math.round(total)) {
        res.status(400).json({
          error: `Please transfer exactly PKR ${total.toLocaleString('en-PK')}`,
        })
        return
      }
    }

    let customer = await getCustomerFromRequest(req)
    if (!customer && !store.guestCheckout) {
      res.status(401).json({ error: 'Please login to checkout' })
      return
    }
    let accountCreated = false
    let passwordHint = ''

    if (!customer) {
      const existing = await supabase
        .from('customers')
        .select('id, name, email, phone, is_guest')
        .eq('email', email)
        .maybeSingle()

      if (existing.data) {
        customer = existing.data
      } else {
        const password = lastSixDigits(phone)
        if (password.length < 6) {
          res.status(400).json({ error: 'Mobile number must have at least 6 digits' })
          return
        }
        const created = await supabase
          .from('customers')
          .insert({
            name,
            email,
            phone,
            password_hash: hashPassword(password),
            is_guest: true,
          })
          .select('id, name, email, phone, is_guest')
          .single()
        if (created.error) throw created.error
        customer = created.data
        accountCreated = true
        passwordHint = password
      }
    }

    let orderNumber = makeOrderNumber()
    for (let i = 0; i < 6; i += 1) {
      const clash = await supabase
        .from('orders')
        .select('id')
        .eq('order_number', orderNumber)
        .maybeSingle()
      if (!clash.data) break
      orderNumber = makeOrderNumber()
    }

    const now = new Date()
    const verifyBy =
      paymentMethod === 'Bank Transfer'
        ? new Date(now.getTime() + 30 * 60 * 1000).toISOString()
        : null

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .insert({
        order_number: orderNumber,
        customer_id: customer?.id || null,
        customer_name: name,
        email,
        phone,
        address,
        city,
        payment_method: paymentMethod,
        payment_status: paymentMethod === 'Bank Transfer' ? 'paid' : 'unpaid',
        payment_verified: false,
        status: 'New',
        subtotal,
        shipping,
        discount,
        total,
        payer_name: paymentMethod === 'Bank Transfer' ? payerName : null,
        transaction_id: paymentMethod === 'Bank Transfer' ? transactionId : null,
        screenshot_url: paymentMethod === 'Bank Transfer' ? screenshotUrl : null,
        verify_by: verifyBy,
        note: [
          note,
          appliedCode ? `Coupon: ${appliedCode}` : '',
          paymentMethod === 'Bank Transfer'
            ? `Transferred: PKR ${Math.round(transferredAmount).toLocaleString('en-PK')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n'),
      })
      .select('*')
      .single()

    if (orderError) throw orderError

    const { error: itemsError } = await supabase.from('order_items').insert(
      items.map((item) => ({
        order_id: order.id,
        ...item,
      })),
    )
    if (itemsError) throw itemsError

    if (couponId) {
      const current = await supabase.from('coupons').select('used').eq('id', couponId).maybeSingle()
      await supabase
        .from('coupons')
        .update({ used: Number(current.data?.used || 0) + 1 })
        .eq('id', couponId)
    }

    if (customer?.id) {
      await supabase.from('cart_items').delete().eq('customer_id', customer.id)
    }

    const itemsMap = await loadOrderItems([order.id])
    const created = mapOrder(order, itemsMap.get(order.id) || [])

    try {
      const payload = {
        orderNumber: String(created.orderNumber || orderNumber),
        customerName: name,
        email,
        phone,
        address,
        city,
        paymentMethod,
        subtotal,
        shipping,
        discount,
        total,
        items: created.items,
        accountCreated,
      }
      await sendOrderConfirmationEmail(payload, store)
      await sendAdminOrderEmail(payload, store)
    } catch (mailError) {
      console.error('Order confirmation email failed:', mailError)
    }

    res.status(201).json({
      item: created,
      accountCreated,
      email,
      passwordHint: accountCreated ? passwordHint : '',
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not create order'
    res.status(500).json({ error: message })
  }
})

router.patch('/:id/verify', async (req, res) => {
  try {
    const id = String(req.params.id || '')
    const supabase = getSupabase()
    const query = supabase.from('orders').select('*')
    const found = isUuid(id)
      ? await query.eq('id', id).maybeSingle()
      : await query.eq('order_number', id).maybeSingle()
    if (found.error) throw found.error
    if (!found.data) {
      res.status(404).json({ error: 'Order not found' })
      return
    }
    if (found.data.payment_method !== 'Bank Transfer') {
      res.status(400).json({ error: 'This order is not a bank transfer' })
      return
    }

    const { data, error } = await supabase
      .from('orders')
      .update({
        payment_verified: true,
        payment_status: 'verified',
        verified_at: new Date().toISOString(),
      })
      .eq('id', found.data.id)
      .select('*')
      .single()
    if (error) throw error

    const itemsMap = await loadAdminOrderItems([data.id])
    const finance = await loadFinance().catch(() => ({ orderProfits: {}, adsSpend: [] }))
    res.json({ item: mapOrder(data, itemsMap.get(data.id) || [], profitOf(finance, data.id)) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not verify payment'
    res.status(500).json({ error: message })
  }
})

router.patch('/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '')
    const supabase = getSupabase()
    const query = supabase.from('orders').select('id')
    const found = isUuid(id)
      ? await query.eq('id', id).maybeSingle()
      : await query.eq('order_number', id).maybeSingle()
    if (found.error) throw found.error
    if (!found.data) {
      res.status(404).json({ error: 'Order not found' })
      return
    }

    const current = await supabase.from('orders').select('*').eq('id', found.data.id).single()
    if (current.error || !current.data) throw current.error || new Error('Order not found')

    const payload: Record<string, unknown> = {}
    const name = req.body?.customerName ?? req.body?.customer_name
    if (typeof name === 'string') payload.customer_name = name.trim()
    if (typeof req.body?.email === 'string') payload.email = req.body.email.trim().toLowerCase()
    if (typeof req.body?.phone === 'string') payload.phone = req.body.phone.trim()
    if (typeof req.body?.address === 'string') payload.address = req.body.address.trim()
    if (typeof req.body?.city === 'string') payload.city = req.body.city.trim()
    if (typeof req.body?.status === 'string') payload.status = req.body.status
    if (typeof req.body?.note === 'string') payload.note = req.body.note
    if (typeof req.body?.trackingNumber === 'string') {
      payload.tracking_number = req.body.trackingNumber
    }
    if (typeof req.body?.courier === 'string') payload.courier = req.body.courier
    if (req.body?.paymentMethod === 'COD' || req.body?.paymentMethod === 'Bank Transfer') {
      payload.payment_method = req.body.paymentMethod
    }
    if (req.body?.shipping != null) payload.shipping = Math.max(0, Number(req.body.shipping) || 0)
    if (req.body?.discount != null) payload.discount = Math.max(0, Number(req.body.discount) || 0)

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : null
    if (rawItems) {
      for (const item of rawItems) {
        const itemId = String(item.id || '')
        if (!itemId) continue
        const itemPatch: Record<string, unknown> = {}
        if (typeof item.name === 'string') itemPatch.name = item.name.trim()
        if (typeof item.size === 'string') itemPatch.size = item.size.trim()
        if (typeof item.color === 'string') itemPatch.color = item.color.trim()
        if (item.price != null) itemPatch.price = Math.max(0, Number(item.price) || 0)
        if (item.qty != null) itemPatch.qty = Math.max(1, Number(item.qty) || 1)
        if (Object.keys(itemPatch).length) {
          const { error: itemError } = await supabase
            .from('order_items')
            .update(itemPatch)
            .eq('id', itemId)
            .eq('order_id', found.data.id)
          if (itemError) throw itemError
        }
      }
    }

    const itemsMapAfter = await loadOrderItems([found.data.id])
    const items = itemsMapAfter.get(found.data.id) || []
    const subtotal = items.reduce(
      (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 1),
      0,
    )
    payload.subtotal = subtotal
    const shipping =
      payload.shipping != null ? Number(payload.shipping) : Number(current.data.shipping || 0)
    const discount =
      payload.discount != null ? Number(payload.discount) : Number(current.data.discount || 0)
    payload.total = Math.max(0, subtotal + shipping - discount)

    const { data, error } = await supabase
      .from('orders')
      .update(payload)
      .eq('id', found.data.id)
      .select('*')
      .single()
    if (error) throw error

    const nextStatus = String(payload.status || data.status || current.data.status || '')
    const delivered = nextStatus === 'Delivered'
    if (req.body?.profit != null) {
      await setOrderProfit({
        orderId: String(data.id),
        orderNumber: String(data.order_number || current.data.order_number || ''),
        amount: req.body.profit,
        delivered,
      })
    } else if (typeof req.body?.status === 'string') {
      await markOrderDelivered(
        String(data.id),
        String(data.order_number || current.data.order_number || ''),
        delivered,
      )
    }

    const itemsMap = await loadAdminOrderItems([data.id])
    const finance = await loadFinance().catch(() => ({ orderProfits: {}, adsSpend: [] }))
    res.json({ item: mapOrder(data, itemsMap.get(data.id) || [], profitOf(finance, data.id)) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not update order'
    res.status(500).json({ error: message })
  }
})

router.delete('/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '')
    const supabase = getSupabase()
    const query = supabase.from('orders').select('id, order_number')
    const found = isUuid(id)
      ? await query.eq('id', id).maybeSingle()
      : await query.eq('order_number', id).maybeSingle()
    if (found.error) throw found.error
    if (!found.data) {
      res.status(404).json({ error: 'Order not found' })
      return
    }

    const { error } = await supabase.from('orders').delete().eq('id', found.data.id)
    if (error) throw error
    res.json({ ok: true, id: found.data.id, orderNumber: found.data.order_number })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not delete order'
    res.status(500).json({ error: message })
  }
})

export default router
