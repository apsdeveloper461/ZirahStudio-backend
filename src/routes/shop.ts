import { Router } from 'express'
import { getCustomerFromRequest } from '../lib/customer.ts'
import { getSupabase } from '../lib/supabase.ts'

const router = Router()

type CartPayload = {
  productId?: string
  product_id?: string
  slug?: string
  name?: string
  image?: string
  price?: number
  qty?: number
  size?: string
  color?: string
}

type WishPayload = {
  productId?: string
  product_id?: string
  slug?: string
  name?: string
  image?: string
  price?: number
}

function mapCart(row: {
  product_id: string
  slug: string
  name: string
  image: string
  price: number | string
  qty: number
  size: string
  color: string
}) {
  return {
    productId: row.product_id,
    slug: row.slug,
    name: row.name,
    image: row.image,
    price: Number(row.price || 0),
    qty: Number(row.qty || 1),
    size: row.size || '',
    color: row.color || '',
  }
}

function mapWish(row: {
  product_id: string
  slug: string
  name: string
  image: string
  price: number | string
}) {
  return {
    productId: row.product_id,
    slug: row.slug,
    name: row.name,
    image: row.image,
    price: Number(row.price || 0),
  }
}

router.get('/cart', async (req, res) => {
  try {
    const customer = await getCustomerFromRequest(req)
    if (!customer) {
      res.json({ items: [] })
      return
    }
    const { data, error } = await getSupabase()
      .from('cart_items')
      .select('product_id, slug, name, image, price, qty, size, color')
      .eq('customer_id', customer.id)
      .order('created_at', { ascending: true })
    if (error) throw error
    res.json({ items: (data || []).map(mapCart) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load cart'
    res.status(500).json({ error: message })
  }
})

router.post('/cart', async (req, res) => {
  try {
    const customer = await getCustomerFromRequest(req)
    if (!customer) {
      res.status(401).json({ error: 'Please login' })
      return
    }

    const items = Array.isArray(req.body?.items) ? (req.body.items as CartPayload[]) : []
    const supabase = getSupabase()
    await supabase.from('cart_items').delete().eq('customer_id', customer.id)

    if (items.length) {
      const rows = items
        .map((item) => ({
          customer_id: customer.id,
          product_id: String(item.productId || item.product_id || ''),
          slug: String(item.slug || ''),
          name: String(item.name || ''),
          image: String(item.image || ''),
          price: Number(item.price || 0),
          qty: Math.max(1, Number(item.qty || 1)),
          size: String(item.size || ''),
          color: String(item.color || ''),
        }))
        .filter((item) => item.product_id && item.name)

      if (rows.length) {
        const { error } = await supabase.from('cart_items').insert(rows)
        if (error) throw error
      }
    }

    const { data, error } = await supabase
      .from('cart_items')
      .select('product_id, slug, name, image, price, qty, size, color')
      .eq('customer_id', customer.id)
    if (error) throw error
    res.json({ items: (data || []).map(mapCart) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not save cart'
    res.status(500).json({ error: message })
  }
})

router.get('/wishlist', async (req, res) => {
  try {
    const customer = await getCustomerFromRequest(req)
    if (!customer) {
      res.json({ items: [] })
      return
    }
    const { data, error } = await getSupabase()
      .from('wishlist_items')
      .select('product_id, slug, name, image, price')
      .eq('customer_id', customer.id)
      .order('created_at', { ascending: true })
    if (error) throw error
    res.json({ items: (data || []).map(mapWish) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load wishlist'
    res.status(500).json({ error: message })
  }
})

router.post('/wishlist', async (req, res) => {
  try {
    const customer = await getCustomerFromRequest(req)
    if (!customer) {
      res.status(401).json({ error: 'Please login' })
      return
    }

    const items = Array.isArray(req.body?.items) ? (req.body.items as WishPayload[]) : []
    const supabase = getSupabase()
    await supabase.from('wishlist_items').delete().eq('customer_id', customer.id)

    if (items.length) {
      const seen = new Set<string>()
      const rows = items
        .map((item) => ({
          customer_id: customer.id,
          product_id: String(item.productId || item.product_id || ''),
          slug: String(item.slug || ''),
          name: String(item.name || ''),
          image: String(item.image || ''),
          price: Number(item.price || 0),
        }))
        .filter((item) => {
          if (!item.product_id || !item.name || seen.has(item.product_id)) return false
          seen.add(item.product_id)
          return true
        })

      if (rows.length) {
        const { error } = await supabase.from('wishlist_items').insert(rows)
        if (error) throw error
      }
    }

    const { data, error } = await supabase
      .from('wishlist_items')
      .select('product_id, slug, name, image, price')
      .eq('customer_id', customer.id)
    if (error) throw error
    res.json({ items: (data || []).map(mapWish) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not save wishlist'
    res.status(500).json({ error: message })
  }
})

export default router
