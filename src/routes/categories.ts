import { Router } from 'express'
import { getSupabase } from '../lib/supabase.js'

const router = Router()

type CategoryRow = {
  id: string
  name: string
  slug: string
  description: string
  parent_id: string | null
  image_url: string | null
  banner_url: string | null
  status: string
  show_in_menu: boolean
  show_in_home: boolean
  sort_order: number
  created_at: string
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => String(item)).filter(Boolean)
}

function unique(list: string[]) {
  return [...new Set(list.map((item) => item.trim()).filter(Boolean))]
}

function readProductCategoryIds(row: { category_id?: string | null; sizes?: unknown }) {
  const fromSizes =
    row.sizes && typeof row.sizes === 'object' && !Array.isArray(row.sizes)
      ? asStringArray((row.sizes as { category_ids?: unknown }).category_ids)
      : []
  return unique([row.category_id || '', ...fromSizes])
}

async function productCountByCategory(all: CategoryRow[]) {
  const { data, error } = await getSupabase()
    .from('products')
    .select('id, category_id, sizes')

  if (error) throw error

  const direct = new Map<string, Set<string>>()
  for (const row of data ?? []) {
    const productId = String((row as { id: string }).id)
    const ids = readProductCategoryIds(row as { category_id?: string | null; sizes?: unknown })
    for (const id of ids) {
      if (!direct.has(id)) direct.set(id, new Set())
      direct.get(id)!.add(productId)
    }
  }

  const children = new Map<string, string[]>()
  for (const row of all) {
    if (!row.parent_id) continue
    const list = children.get(row.parent_id) || []
    list.push(row.id)
    children.set(row.parent_id, list)
  }

  const counts = new Map<string, number>()
  for (const row of all) {
    if (row.parent_id) {
      counts.set(row.id, direct.get(row.id)?.size || 0)
      continue
    }
    const ids = new Set(direct.get(row.id) || [])
    for (const childId of children.get(row.id) || []) {
      for (const productId of direct.get(childId) || []) ids.add(productId)
    }
    counts.set(row.id, ids.size)
  }
  return counts
}

function mapRow(row: CategoryRow, all: CategoryRow[], counts?: Map<string, number>) {
  const parent = all.find((item) => item.id === row.parent_id)
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    parent_id: row.parent_id,
    parent_name: parent?.name ?? null,
    image_url: row.image_url,
    banner_url: row.banner_url,
    status: row.status,
    show_in_menu: row.show_in_menu,
    show_in_home: row.show_in_home,
    sort_order: row.sort_order,
    created_at: row.created_at,
    subcategories: all.filter((item) => item.parent_id === row.id).length,
    product_count: counts?.get(row.id) ?? 0,
  }
}

async function loadAll() {
  const { data, error } = await getSupabase()
    .from('categories')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (error) throw error
  return (data ?? []) as CategoryRow[]
}

router.get('/', async (req, res) => {
  try {
    const all = await loadAll()
    const counts = await productCountByCategory(all)
    const type = String(req.query.type || 'all')
    const status = String(req.query.status || '')

    let rows = all
    if (type === 'parent') rows = all.filter((item) => !item.parent_id)
    if (type === 'sub') rows = all.filter((item) => item.parent_id)
    if (status) rows = rows.filter((item) => item.status === status)

    res.json({ items: rows.map((row) => mapRow(row, all, counts)) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load categories'
    res.status(500).json({ error: message })
  }
})

router.post('/bulk', async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids)
      ? [...new Set(req.body.ids.map((id: unknown) => String(id || '').trim()).filter(Boolean))]
      : []
    const action = String(req.body?.action || '')

    if (!ids.length) {
      res.status(400).json({ error: 'Select at least one category' })
      return
    }
    if (!['activate', 'deactivate', 'delete'].includes(action)) {
      res.status(400).json({ error: 'Invalid action' })
      return
    }

    const supabase = getSupabase()

    if (action === 'delete') {
      const { error } = await supabase.from('categories').delete().in('id', ids)
      if (error) throw error
      res.json({ ok: true, count: ids.length })
      return
    }

    const status = action === 'activate' ? 'Active' : 'Inactive'
    const { error } = await supabase
      .from('categories')
      .update({ status, updated_at: new Date().toISOString() })
      .in('id', ids)

    if (error) throw error
    res.json({ ok: true, count: ids.length, status })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update categories'
    res.status(500).json({ error: message })
  }
})

router.get('/:id', async (req, res) => {
  try {
    const all = await loadAll()
    const counts = await productCountByCategory(all)
    const row = all.find((item) => item.id === req.params.id)
    if (!row) {
      res.status(404).json({ error: 'Category not found' })
      return
    }
    res.json({ item: mapRow(row, all, counts) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load category'
    res.status(500).json({ error: message })
  }
})

router.patch('/reorder', async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : []
    if (!items.length) {
      res.status(400).json({ error: 'No category order sent' })
      return
    }

    const supabase = getSupabase()
    const now = new Date().toISOString()

    await Promise.all(
      items.map((item: { id: string; sort_order: number }) =>
        supabase
          .from('categories')
          .update({ sort_order: Number(item.sort_order) || 0, updated_at: now })
          .eq('id', item.id),
      ),
    )

    res.json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to save order'
    res.status(500).json({ error: message })
  }
})

router.post('/', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim()
    if (!name) {
      res.status(400).json({ error: 'Category name is required' })
      return
    }

    const slug = slugify(String(req.body?.slug || name))
    if (!slug) {
      res.status(400).json({ error: 'Valid slug is required' })
      return
    }

    const parentId = req.body?.parent_id || null
    const payload = {
      name,
      slug,
      description: String(req.body?.description || ''),
      parent_id: parentId,
      image_url: req.body?.image_url || null,
      banner_url: req.body?.banner_url || null,
      status: req.body?.status || 'Active',
      show_in_menu: req.body?.show_in_menu !== false,
      show_in_home: Boolean(req.body?.show_in_home),
      sort_order: Number(req.body?.sort_order || 0),
    }

    const { data, error } = await getSupabase()
      .from('categories')
      .insert(payload)
      .select('*')
      .single()

    if (error) {
      if (error.code === '23505') {
        res.status(409).json({ error: 'This slug is already used' })
        return
      }
      throw error
    }

    const all = await loadAll()
    const counts = await productCountByCategory(all)
    res.status(201).json({ item: mapRow(data as CategoryRow, all, counts) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create category'
    res.status(500).json({ error: message })
  }
})

router.patch('/:id', async (req, res) => {
  try {
    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    }

    if (req.body?.name !== undefined) updates.name = String(req.body.name).trim()
    if (req.body?.slug !== undefined) updates.slug = slugify(String(req.body.slug))
    if (req.body?.description !== undefined) {
      updates.description = String(req.body.description)
    }
    if (req.body?.parent_id !== undefined) updates.parent_id = req.body.parent_id || null
    if (req.body?.image_url !== undefined) updates.image_url = req.body.image_url
    if (req.body?.banner_url !== undefined) updates.banner_url = req.body.banner_url
    if (req.body?.status !== undefined) updates.status = req.body.status
    if (req.body?.show_in_menu !== undefined) updates.show_in_menu = req.body.show_in_menu
    if (req.body?.show_in_home !== undefined) updates.show_in_home = req.body.show_in_home
    if (req.body?.sort_order !== undefined) updates.sort_order = Number(req.body.sort_order)

    const { data, error } = await getSupabase()
      .from('categories')
      .update(updates)
      .eq('id', req.params.id)
      .select('*')
      .single()

    if (error) throw error
    if (!data) {
      res.status(404).json({ error: 'Category not found' })
      return
    }

    const all = await loadAll()
    const counts = await productCountByCategory(all)
    res.json({ item: mapRow(data as CategoryRow, all, counts) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update category'
    res.status(500).json({ error: message })
  }
})

router.delete('/:id', async (req, res) => {
  try {
    const { error } = await getSupabase().from('categories').delete().eq('id', req.params.id)
    if (error) throw error
    res.json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete category'
    res.status(500).json({ error: message })
  }
})

export default router
