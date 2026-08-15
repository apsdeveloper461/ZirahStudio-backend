import { Router } from 'express'
import { getSupabase } from '../lib/supabase.ts'

const router = Router()

function asStringArray(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => String(item || '')).filter(Boolean)
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed.map((item) => String(item || '')).filter(Boolean)
    } catch {
      return [value]
    }
  }
  return []
}

function mapStatus(value: unknown) {
  const status = String(value || '')
  if (status === 'Pending' || status === 'Disapproved') return status
  return 'Approved'
}

function titleFrom(comment: string) {
  const first = comment.split(/[.!\n]/)[0].trim()
  return first.slice(0, 60) || 'Customer review'
}

router.get('/', async (_req, res) => {
  try {
    const supabase = getSupabase()
    const withStatus = await supabase
      .from('product_reviews')
      .select('id, product_id, name, rating, comment, images, created_at, status, admin_note')
      .order('created_at', { ascending: false })

    const fallback = withStatus.error
      ? await supabase
          .from('product_reviews')
          .select('id, product_id, name, rating, comment, images, created_at')
          .order('created_at', { ascending: false })
      : null

    if (fallback?.error) throw fallback.error
    const list = (fallback?.data || withStatus.data || []) as Record<string, unknown>[]
    const productIds = [
      ...new Set(list.map((row) => String(row.product_id || '')).filter(Boolean)),
    ]
    const products = productIds.length
      ? ((
          await supabase.from('products').select('id, name, sku').in('id', productIds)
        ).data ?? [])
      : []
    const productMap = new Map(products.map((item) => [item.id, item]))

    const names = [...new Set(list.map((row) => String(row.name || '')).filter(Boolean))]
    const customers = names.length
      ? ((
          await supabase
            .from('customers')
            .select('id, name, email, phone, is_guest')
            .in('name', names)
        ).data ?? [])
      : []
    const customerByName = new Map(customers.map((item) => [item.name, item]))

    res.json({
      items: list.map((row) => {
        const product = productMap.get(String(row.product_id))
        const customer = customerByName.get(String(row.name || ''))
        const comment = String(row.comment || '')
        const created = String(row.created_at || '')
        const date = created ? new Date(created) : new Date()
        return {
          id: row.id,
          title: titleFrom(comment),
          comment,
          rating: Number(row.rating || 5),
          product: product?.name || 'Product',
          productId: row.product_id,
          sku: product?.sku || '',
          customer: row.name || 'Customer',
          email: customer?.email || '',
          phone: customer?.phone || '',
          verified: Boolean(customer && !customer.is_guest),
          status: mapStatus((row as { status?: unknown }).status),
          date: date.toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          }),
          time: date.toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          photos: asStringArray(row.images),
          adminNote: String((row as { admin_note?: unknown }).admin_note || ''),
          createdAt: created,
        }
      }),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load reviews'
    res.status(500).json({ error: message })
  }
})

router.patch('/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '')
    const payload: Record<string, unknown> = {}
    if (req.body?.status) payload.status = mapStatus(req.body.status)
    if (req.body?.adminNote !== undefined) payload.admin_note = String(req.body.adminNote || '')

    if (!Object.keys(payload).length) {
      res.json({ ok: true })
      return
    }

    const { error } = await getSupabase().from('product_reviews').update(payload).eq('id', id)
    if (error && /column/i.test(error.message)) {
      res.json({ ok: true, localOnly: true })
      return
    }
    if (error) throw error
    res.json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not update review'
    res.status(500).json({ error: message })
  }
})

router.delete('/:id', async (req, res) => {
  try {
    const { error } = await getSupabase()
      .from('product_reviews')
      .delete()
      .eq('id', String(req.params.id || ''))
    if (error) throw error
    res.json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not delete review'
    res.status(500).json({ error: message })
  }
})

export default router
