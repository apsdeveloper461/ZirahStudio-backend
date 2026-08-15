import { Router } from 'express'
import { getSupabase } from '../lib/supabase.js'

const router = Router()

type CouponRow = {
  id: string
  code: string
  event_name: string
  description: string
  discount_type: string
  discount_value: number | string
  applies_to: string
  eligibility: string
  min_order: number | string | null
  max_discount: number | string | null
  usage_limit: number | null
  used: number
  per_customer: number | null
  start_date: string | null
  end_date: string | null
  active: boolean
  created_at: string
}

function couponStatus(row: CouponRow) {
  if (!row.active) return 'Inactive'
  const today = new Date().toISOString().slice(0, 10)
  if (row.end_date && row.end_date < today) return 'Expired'
  if (row.start_date && row.start_date > today) return 'Scheduled'
  if (row.usage_limit != null && Number(row.used) >= Number(row.usage_limit)) return 'Used'
  return 'Active'
}

function mapCoupon(
  row: CouponRow,
  products: { id: string; name: string }[] = [],
  customers: { id: string; name: string; email: string; phone: string }[] = [],
) {
  return {
    id: row.id,
    code: row.code,
    eventName: row.event_name,
    name: row.event_name,
    description: row.description || '',
    type: row.discount_type,
    value: Number(row.discount_value || 0),
    appliesTo: row.applies_to === 'selected' ? 'Selected Products' : 'All Products',
    eligibility: row.eligibility === 'selected' ? 'Selected Customers' : 'All Customers',
    minOrder: row.min_order == null ? null : Number(row.min_order),
    maxDiscount: row.max_discount == null ? null : Number(row.max_discount),
    usageLimit: row.usage_limit,
    used: Number(row.used || 0),
    perCustomer: row.per_customer,
    startDate: row.start_date || '',
    endDate: row.end_date || '',
    active: Boolean(row.active),
    status: couponStatus(row),
    productIds: products.map((item) => item.id),
    products,
    customerIds: customers.map((item) => item.id),
    customers: customers.map((item) => ({
      id: item.id,
      name: item.name,
      email: item.email,
      phone: item.phone,
    })),
    createdAt: row.created_at,
  }
}

async function loadLinks(couponIds: string[]) {
  const productsByCoupon = new Map<string, { id: string; name: string }[]>()
  const customersByCoupon = new Map<string, { id: string; name: string; email: string; phone: string }[]>()
  if (!couponIds.length) return { productsByCoupon, customersByCoupon }

  const supabase = getSupabase()
  const productLinks = await supabase
    .from('coupon_products')
    .select('coupon_id, product_id')
    .in('coupon_id', couponIds)
  const customerLinks = await supabase
    .from('coupon_customers')
    .select('coupon_id, customer_id')
    .in('coupon_id', couponIds)

  const productIds = [...new Set((productLinks.data || []).map((row) => row.product_id))]
  const customerIds = [...new Set((customerLinks.data || []).map((row) => row.customer_id))]

  const products = productIds.length
    ? await supabase.from('products').select('id, name').in('id', productIds)
    : { data: [] as { id: string; name: string }[] }
  const customers = customerIds.length
    ? await supabase.from('customers').select('id, name, email, phone').in('id', customerIds)
    : { data: [] as { id: string; name: string; email: string; phone: string }[] }

  const productMap = new Map((products.data || []).map((item) => [item.id, item]))
  const customerMap = new Map((customers.data || []).map((item) => [item.id, item]))

  for (const link of productLinks.data || []) {
    const product = productMap.get(link.product_id)
    if (!product) continue
    const list = productsByCoupon.get(link.coupon_id) || []
    list.push(product)
    productsByCoupon.set(link.coupon_id, list)
  }
  for (const link of customerLinks.data || []) {
    const customer = customerMap.get(link.customer_id)
    if (!customer) continue
    const list = customersByCoupon.get(link.coupon_id) || []
    list.push(customer)
    customersByCoupon.set(link.coupon_id, list)
  }

  return { productsByCoupon, customersByCoupon }
}

export type CouponQuote = {
  couponId: string | null
  code: string
  label: string
  type: string
  discount: number
  freeShipping: boolean
}

export async function quoteCoupon(input: {
  code: string
  email?: string
  customerId?: string | null
  items: { productId: string; price: number; qty: number }[]
  subtotal: number
}): Promise<CouponQuote> {
  const code = String(input.code || '').trim().toUpperCase()
  if (!code) throw new Error('Enter a coupon code')

  const supabase = getSupabase()
  const found = await supabase.from('coupons').select('*').eq('code', code).maybeSingle()
  if (found.error) throw found.error

  if (found.data) {
    const row = found.data as CouponRow
    if (couponStatus(row) !== 'Active') {
      throw new Error('This coupon is not active')
    }
    if (row.min_order != null && input.subtotal < Number(row.min_order)) {
      throw new Error(`Minimum order is PKR ${Number(row.min_order).toLocaleString('en-PK')}`)
    }

    const { productsByCoupon, customersByCoupon } = await loadLinks([row.id])
    const products = productsByCoupon.get(row.id) || []
    const customers = customersByCoupon.get(row.id) || []

    if (row.eligibility === 'selected') {
      const allowed = customers.some(
        (item) =>
          item.id === input.customerId ||
          item.email.toLowerCase() === String(input.email || '').trim().toLowerCase(),
      )
      if (!allowed) throw new Error('This coupon is not for your account')
    }

    let eligible = input.subtotal
    if (row.applies_to === 'selected') {
      const ids = new Set(products.map((item) => item.id))
      eligible = input.items
        .filter((item) => ids.has(item.productId))
        .reduce((sum, item) => sum + item.price * item.qty, 0)
      if (!eligible) throw new Error('This coupon is not valid for these products')
    }

    const type = String(row.discount_type || 'Percentage')
    let discount = 0
    let freeShipping = false
    if (type === 'Free Shipping') {
      freeShipping = true
    } else if (type === 'Percentage') {
      discount = (eligible * Number(row.discount_value || 0)) / 100
      if (row.max_discount != null) discount = Math.min(discount, Number(row.max_discount))
    } else {
      discount = Math.min(Number(row.discount_value || 0), eligible)
    }
    discount = Math.round(Math.max(0, discount))

    return {
      couponId: row.id,
      code: row.code,
      label: row.event_name || row.code,
      type,
      discount,
      freeShipping,
    }
  }

  const email = String(input.email || '').trim().toLowerCase()
  if (!email) throw new Error('Invalid coupon code')
  const newsletter = await supabase
    .from('newsletter_subscribers')
    .select('email, coupon_code')
    .eq('coupon_code', code)
    .eq('email', email)
    .maybeSingle()
  if (!newsletter.data) throw new Error('Invalid coupon code')

  return {
    couponId: null,
    code,
    label: 'Newsletter 10% off',
    type: 'Percentage',
    discount: Math.round((input.subtotal * 10) / 100),
    freeShipping: false,
  }
}

function payloadFromBody(body: Record<string, unknown>) {
  const code = String(body.code || '').trim().toUpperCase()
  const eventName = String(body.eventName || body.name || '').trim()
  const discountType = String(body.type || body.discountType || 'Percentage')
  const appliesTo = String(body.appliesTo || 'All Products')
  const eligibility = String(body.eligibility || 'All Customers')

  return {
    code,
    event_name: eventName,
    description: String(body.description || '').trim(),
    discount_type: discountType,
    discount_value: discountType === 'Free Shipping' ? 0 : Number(body.value || 0),
    applies_to: appliesTo === 'Selected Products' ? 'selected' : 'all',
    eligibility: eligibility === 'Selected Customers' ? 'selected' : 'all',
    min_order: body.minOrder === '' || body.minOrder == null ? null : Number(body.minOrder),
    max_discount:
      body.maxDiscount === '' || body.maxDiscount == null ? null : Number(body.maxDiscount),
    usage_limit: body.usageLimit == null ? null : Number(body.usageLimit),
    per_customer: body.perCustomer == null ? null : Number(body.perCustomer),
    start_date: String(body.startDate || '') || null,
    end_date: String(body.endDate || '') || null,
    active: body.active !== false,
  }
}

async function replaceLinks(
  couponId: string,
  productIds: string[],
  customerIds: string[],
  appliesSelected: boolean,
  customersSelected: boolean,
) {
  const supabase = getSupabase()
  await supabase.from('coupon_products').delete().eq('coupon_id', couponId)
  await supabase.from('coupon_customers').delete().eq('coupon_id', couponId)

  if (appliesSelected && productIds.length) {
    const { error } = await supabase.from('coupon_products').insert(
      productIds.map((productId) => ({ coupon_id: couponId, product_id: productId })),
    )
    if (error) throw error
  }
  if (customersSelected && customerIds.length) {
    const { error } = await supabase.from('coupon_customers').insert(
      customerIds.map((customerId) => ({ coupon_id: couponId, customer_id: customerId })),
    )
    if (error) throw error
  }
}

router.get('/', async (_req, res) => {
  try {
    const { data, error } = await getSupabase()
      .from('coupons')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) throw error
    const ids = (data || []).map((row) => row.id)
    const { productsByCoupon, customersByCoupon } = await loadLinks(ids)
    res.json({
      items: (data || []).map((row) =>
        mapCoupon(row, productsByCoupon.get(row.id) || [], customersByCoupon.get(row.id) || []),
      ),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load coupons'
    res.status(500).json({ error: message })
  }
})

router.get('/public', async (_req, res) => {
  try {
    const { data, error } = await getSupabase()
      .from('coupons')
      .select('id, code, event_name, description, discount_type, discount_value, applies_to, eligibility, start_date, end_date, active, usage_limit, used')
      .eq('active', true)
      .eq('eligibility', 'all')
      .order('created_at', { ascending: false })
    if (error) throw error

    const items = (data || [])
      .filter((row) => couponStatus(row as CouponRow) === 'Active')
      .map((row) => ({
        id: row.id,
        code: row.code,
        eventName: row.event_name,
        description: row.description || '',
        type: row.discount_type,
        value: Number(row.discount_value || 0),
        appliesTo: row.applies_to === 'selected' ? 'Selected Products' : 'All Products',
      }))

    res.json({ items })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load offers'
    res.status(500).json({ error: message })
  }
})

router.post('/apply', async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : []
    const subtotal = items.reduce(
      (sum: number, item: { price?: number; qty?: number }) =>
        sum + Number(item.price || 0) * Math.max(1, Number(item.qty || 1)),
      0,
    )
    const quote = await quoteCoupon({
      code: String(req.body?.code || ''),
      email: String(req.body?.email || ''),
      customerId: String(req.body?.customerId || '') || null,
      items: items.map((item: { productId?: string; product_id?: string; price?: number; qty?: number }) => ({
        productId: String(item.productId || item.product_id || ''),
        price: Number(item.price || 0),
        qty: Math.max(1, Number(item.qty || 1)),
      })),
      subtotal,
    })
    res.json({ item: quote })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not apply coupon'
    res.status(400).json({ error: message })
  }
})

router.get('/:id', async (req, res) => {
  try {
    const { data, error } = await getSupabase()
      .from('coupons')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle()
    if (error) throw error
    if (!data) {
      res.status(404).json({ error: 'Coupon not found' })
      return
    }
    const { productsByCoupon, customersByCoupon } = await loadLinks([data.id])
    res.json({
      item: mapCoupon(
        data,
        productsByCoupon.get(data.id) || [],
        customersByCoupon.get(data.id) || [],
      ),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load coupon'
    res.status(500).json({ error: message })
  }
})

router.post('/', async (req, res) => {
  try {
    const body = req.body || {}
    const payload = payloadFromBody(body)
    if (!payload.code) {
      res.status(400).json({ error: 'Enter a coupon code' })
      return
    }
    if (!payload.event_name) {
      res.status(400).json({ error: 'Enter an event name' })
      return
    }
    if (payload.discount_type !== 'Free Shipping' && payload.discount_value <= 0) {
      res.status(400).json({ error: 'Enter a discount value' })
      return
    }

    const productIds = Array.isArray(body.productIds)
      ? body.productIds.map((id: unknown) => String(id)).filter(Boolean)
      : []
    const customerIds = Array.isArray(body.customerIds)
      ? body.customerIds.map((id: unknown) => String(id)).filter(Boolean)
      : []

    if (payload.applies_to === 'selected' && !productIds.length) {
      res.status(400).json({ error: 'Select at least one product' })
      return
    }
    if (payload.eligibility === 'selected' && !customerIds.length) {
      res.status(400).json({ error: 'Select at least one customer' })
      return
    }

    const { data, error } = await getSupabase()
      .from('coupons')
      .insert(payload)
      .select('*')
      .single()
    if (error) {
      if (error.code === '23505') {
        res.status(409).json({ error: 'This coupon code already exists' })
        return
      }
      throw error
    }

    await replaceLinks(
      data.id,
      productIds,
      customerIds,
      payload.applies_to === 'selected',
      payload.eligibility === 'selected',
    )
    const { productsByCoupon, customersByCoupon } = await loadLinks([data.id])
    res.status(201).json({
      item: mapCoupon(
        data,
        productsByCoupon.get(data.id) || [],
        customersByCoupon.get(data.id) || [],
      ),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not create coupon'
    res.status(500).json({ error: message })
  }
})

router.patch('/:id', async (req, res) => {
  try {
    const body = req.body || {}
    const payload = payloadFromBody(body)
    if (!payload.code || !payload.event_name) {
      res.status(400).json({ error: 'Code and event name are required' })
      return
    }

    const productIds = Array.isArray(body.productIds)
      ? body.productIds.map((id: unknown) => String(id)).filter(Boolean)
      : []
    const customerIds = Array.isArray(body.customerIds)
      ? body.customerIds.map((id: unknown) => String(id)).filter(Boolean)
      : []

    const { data, error } = await getSupabase()
      .from('coupons')
      .update(payload)
      .eq('id', req.params.id)
      .select('*')
      .single()
    if (error) {
      if (error.code === '23505') {
        res.status(409).json({ error: 'This coupon code already exists' })
        return
      }
      throw error
    }

    await replaceLinks(
      data.id,
      productIds,
      customerIds,
      payload.applies_to === 'selected',
      payload.eligibility === 'selected',
    )
    const { productsByCoupon, customersByCoupon } = await loadLinks([data.id])
    res.json({
      item: mapCoupon(
        data,
        productsByCoupon.get(data.id) || [],
        customersByCoupon.get(data.id) || [],
      ),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not update coupon'
    res.status(500).json({ error: message })
  }
})

router.delete('/:id', async (req, res) => {
  try {
    const { error } = await getSupabase().from('coupons').delete().eq('id', req.params.id)
    if (error) throw error
    res.json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not delete coupon'
    res.status(500).json({ error: message })
  }
})

export default router
