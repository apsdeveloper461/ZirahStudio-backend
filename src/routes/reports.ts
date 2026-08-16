import { Router } from 'express'
import { getSupabase } from '../lib/supabase.js'

const router = Router()
const COLORS = ['#e91e63', '#8b5cf6', '#3b82f6', '#f59e0b', '#16a34a', '#9ca3af', '#dc2626']
const TONES = ['#fce7f3', '#ffedd5', '#ede9fe', '#dcfce7', '#e0f2fe']

function pkr(value: number) {
  return `Rs. ${Math.round(value).toLocaleString('en-PK')}`
}

function dayKey(value: string) {
  return new Date(value).toISOString().slice(0, 10)
}

function dayLabel(value: string) {
  return new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}

function lastDays(count: number) {
  const days: { key: string; label: string }[] = []
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - i)
    days.push({
      key: date.toISOString().slice(0, 10),
      label: date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
    })
  }
  return days
}

function paymentLabel(value: unknown) {
  const v = String(value || '').toLowerCase()
  if (v.includes('jazz')) return 'JazzCash'
  if (v.includes('easy')) return 'EasyPaisa'
  if (v.includes('bank') || v.includes('transfer')) return 'Bank Transfer'
  if (v.includes('card')) return 'Card'
  return 'Cash on Delivery'
}

function statusGroup(status: string) {
  if (status === 'Delivered') return 'Delivered'
  if (status === 'Cancelled' || status === 'Refunded') return 'Cancelled'
  if (status === 'New') return 'Pending'
  return 'Processing'
}

function couponFromNote(note: unknown) {
  const match = String(note || '').match(/Coupon:\s*([A-Z0-9-]+)/i)
  return match?.[1]?.toUpperCase() || ''
}

function percent(part: number, total: number) {
  if (!total) return 0
  return Math.round((part / total) * 1000) / 10
}

function percentChange(current: number, previous: number) {
  if (!previous && !current) return { change: '0%', up: true }
  if (!previous) return { change: '+100%', up: true }
  const pct = Math.round(((current - previous) / previous) * 1000) / 10
  return {
    change: `${pct > 0 ? '+' : ''}${pct}%`,
    up: pct >= 0,
  }
}

router.get('/', async (_req, res) => {
  try {
    const supabase = getSupabase()
    const [ordersRes, customersRes] = await Promise.all([
      supabase
        .from('orders')
        .select(
          'id, order_number, customer_id, email, payment_method, status, subtotal, discount, total, note, created_at',
        )
        .order('created_at', { ascending: false }),
      supabase.from('customers').select('id, created_at, is_guest'),
    ])
    if (ordersRes.error) throw ordersRes.error
    if (customersRes.error) throw customersRes.error

    const orders = ordersRes.data || []
    const customers = customersRes.data || []
    const valid = orders.filter(
      (row) => row.status !== 'Cancelled' && row.status !== 'Refunded',
    )
    const refunded = orders.filter(
      (row) => row.status === 'Cancelled' || row.status === 'Refunded',
    )
    const orderIds = orders.map((row) => row.id)
    const items = orderIds.length
      ? ((
          await supabase
            .from('order_items')
            .select('order_id, product_id, name, price, qty')
            .in('order_id', orderIds)
        ).data ?? [])
      : []
    const validIds = new Set(valid.map((row) => row.id))
    const validItems = items.filter((item) => validIds.has(item.order_id))

    const productIds = [
      ...new Set(validItems.map((item) => String(item.product_id || '')).filter(Boolean)),
    ]
    const products = productIds.length
      ? ((
          await supabase.from('products').select('id, name, category_id').in('id', productIds)
        ).data ?? [])
      : []
    const categoryIds = [
      ...new Set(products.map((row) => String(row.category_id || '')).filter(Boolean)),
    ]
    const categories = categoryIds.length
      ? ((
          await supabase.from('categories').select('id, name, parent_id').in('id', categoryIds)
        ).data ?? [])
      : []
    const parentIds = [
      ...new Set(categories.map((row) => String(row.parent_id || '')).filter(Boolean)),
    ]
    const parents = parentIds.length
      ? ((
          await supabase.from('categories').select('id, name').in('id', parentIds)
        ).data ?? [])
      : []
    const parentName = new Map(parents.map((row) => [row.id, row.name]))
    const categoryName = new Map(
      categories.map((row) => [
        row.id,
        parentName.get(String(row.parent_id || '')) || row.name,
      ]),
    )
    const productCategory = new Map(
      products.map((row) => [
        row.id,
        categoryName.get(String(row.category_id || '')) || 'Others',
      ]),
    )

    const revenue = valid.reduce((sum, row) => sum + Number(row.total || 0), 0)
    const discountGiven = valid.reduce((sum, row) => sum + Number(row.discount || 0), 0)
    const refundAmount = refunded.reduce((sum, row) => sum + Number(row.total || 0), 0)
    const aov = valid.length ? revenue / valid.length : 0

    const days = lastDays(7)
    const salesByDay = new Map(days.map((day) => [day.key, 0]))
    const ordersByDay = new Map(days.map((day) => [day.key, 0]))
    for (const row of valid) {
      const key = dayKey(String(row.created_at))
      if (salesByDay.has(key)) {
        salesByDay.set(key, (salesByDay.get(key) || 0) + Number(row.total || 0))
        ordersByDay.set(key, (ordersByDay.get(key) || 0) + 1)
      }
    }

    const categoryTotals = new Map<string, number>()
    const productTotals = new Map<string, { name: string; orders: number; revenue: number }>()
    for (const item of validItems) {
      const qty = Number(item.qty || 1)
      const line = Number(item.price || 0) * qty
      const cat = productCategory.get(String(item.product_id || '')) || 'Others'
      categoryTotals.set(cat, (categoryTotals.get(cat) || 0) + line)
      const current = productTotals.get(String(item.product_id || item.name)) || {
        name: String(item.name || 'Product'),
        orders: 0,
        revenue: 0,
      }
      current.orders += qty
      current.revenue += line
      productTotals.set(String(item.product_id || item.name), current)
    }

    const categorySum = [...categoryTotals.values()].reduce((sum, value) => sum + value, 0)
    const salesByCategory = [...categoryTotals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, value], index) => ({
        name,
        value,
        percent: percent(value, categorySum),
        color: COLORS[index % COLORS.length],
      }))

    const paymentTotals = new Map<string, number>()
    for (const row of valid) {
      const label = paymentLabel(row.payment_method)
      paymentTotals.set(label, (paymentTotals.get(label) || 0) + Number(row.total || 0))
    }
    const paymentSum = [...paymentTotals.values()].reduce((sum, value) => sum + value, 0)
    const salesByPayment = [...paymentTotals.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, value], index) => ({
        name,
        value,
        percent: percent(value, paymentSum),
        color: COLORS[index % COLORS.length],
      }))

    const statusTotals = new Map<string, number>()
    for (const row of orders) {
      const group = statusGroup(String(row.status || 'New'))
      statusTotals.set(group, (statusTotals.get(group) || 0) + 1)
    }
    const statusSum = orders.length
    const orderStatus = ['Delivered', 'Processing', 'Pending', 'Cancelled']
      .filter((name) => statusTotals.get(name))
      .map((name) => ({
        name,
        value: statusTotals.get(name) || 0,
        percent: percent(statusTotals.get(name) || 0, statusSum),
        color:
          name === 'Delivered'
            ? '#16a34a'
            : name === 'Processing'
              ? '#f59e0b'
              : name === 'Pending'
                ? '#e91e63'
                : '#dc2626',
      }))

    const weekAgo = new Date()
    weekAgo.setDate(weekAgo.getDate() - 7)
    const twoWeeksAgo = new Date()
    twoWeeksAgo.setDate(twoWeeksAgo.getDate() - 14)
    const weekStart = weekAgo.getTime()
    const prevStart = twoWeeksAgo.getTime()
    const now = Date.now()

    const thisWeekOrders = valid.filter((row) => {
      const t = new Date(String(row.created_at)).getTime()
      return t >= weekStart && t <= now
    })
    const prevWeekOrders = valid.filter((row) => {
      const t = new Date(String(row.created_at)).getTime()
      return t >= prevStart && t < weekStart
    })
    const thisWeekSales = thisWeekOrders.reduce((sum, row) => sum + Number(row.total || 0), 0)
    const prevWeekSales = prevWeekOrders.reduce((sum, row) => sum + Number(row.total || 0), 0)
    const newCustomers = customers.filter(
      (row) => new Date(String(row.created_at)).getTime() >= weekStart,
    ).length
    const prevCustomers = customers.filter((row) => {
      const t = new Date(String(row.created_at)).getTime()
      return t >= prevStart && t < weekStart
    }).length
    const salesTrend = percentChange(thisWeekSales, prevWeekSales)
    const ordersTrend = percentChange(thisWeekOrders.length, prevWeekOrders.length)
    const customersTrend = percentChange(newCustomers, prevCustomers)
    const ordersByCustomer = new Map<string, number>()
    for (const row of valid) {
      const key = String(row.customer_id || row.email || '')
      if (!key) continue
      ordersByCustomer.set(key, (ordersByCustomer.get(key) || 0) + 1)
    }
    const returning = [...ordersByCustomer.values()].filter((count) => count > 1).length

    const couponOrders = valid.filter((row) => couponFromNote(row.note))
    const couponDiscount = couponOrders.reduce(
      (sum, row) => sum + Number(row.discount || 0),
      0,
    )

    const from = days[0]?.label || ''
    const to = days[days.length - 1]?.label || ''

    res.json({
      range: `${from} – ${to}`,
      kpis: [
        {
          title: 'Total Revenue',
          value: pkr(revenue),
          change: salesTrend.change,
          up: salesTrend.up,
        },
        {
          title: 'Total Orders',
          value: String(orders.length),
          change: ordersTrend.change,
          up: ordersTrend.up,
        },
        {
          title: 'Total Customers',
          value: String(customers.length),
          change: customersTrend.change,
          up: customersTrend.up,
        },
        {
          title: 'Average Order Value',
          value: pkr(aov),
          change: valid.length ? 'Paid orders' : 'No orders yet',
          up: true,
        },
        {
          title: 'Discount Given',
          value: pkr(discountGiven),
          change: `${couponOrders.length} coupon orders`,
          up: false,
        },
      ],
      salesSeries: days.map((day) => ({
        label: day.label,
        value: salesByDay.get(day.key) || 0,
      })),
      ordersSeries: days.map((day) => ({
        label: day.label,
        value: ordersByDay.get(day.key) || 0,
      })),
      salesByCategory,
      salesByPayment,
      topProducts: [...productTotals.values()]
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 6)
        .map((item, index) => ({
          name: item.name,
          orders: item.orders,
          revenue: item.revenue,
          tone: TONES[index % TONES.length],
        })),
      orderStatus,
      customers: [
        { label: 'New Customers', value: String(newCustomers), change: 'Last 7 days', up: true },
        { label: 'Returning Customers', value: String(returning), change: 'Repeat orders', up: true },
        { label: 'Total Customers', value: String(customers.length), change: 'All time', up: true },
      ],
      coupons: [
        { label: 'Coupons Used', value: String(couponOrders.length) },
        { label: 'Discount Amount', value: pkr(couponDiscount) },
        { label: 'Orders via Coupons', value: String(couponOrders.length) },
        {
          label: 'Coupon Usage Rate',
          value: `${percent(couponOrders.length, valid.length)}%`,
        },
      ],
      refunds: [
        { label: 'Refund / Cancelled Orders', value: String(refunded.length) },
        { label: 'Refunds Issued', value: pkr(refundAmount) },
        { label: 'Net Revenue', value: pkr(Math.max(0, revenue)) },
      ],
      refundOrders: refunded.slice(0, 12).map((row) => ({
        id: row.order_number,
        status: row.status,
        total: Number(row.total || 0),
        date: dayLabel(String(row.created_at)),
      })),
      summary: [
        { label: 'Total Revenue', value: pkr(revenue) },
        { label: 'Total Orders', value: String(orders.length) },
        { label: 'Total Customers', value: String(customers.length) },
        { label: 'Average Order Value', value: pkr(aov) },
        { label: 'Refunds Issued', value: pkr(refundAmount) },
        { label: 'Net Revenue', value: pkr(Math.max(0, revenue)) },
      ],
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load reports'
    res.status(500).json({ error: message })
  }
})

export default router
