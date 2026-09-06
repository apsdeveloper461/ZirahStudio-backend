import { Router } from 'express'
import { getCustomerFromRequest } from '../lib/customer.js'
import { customerPurchasedProduct, customerReviewedProduct } from '../lib/purchases.js'
import { loadStoreSettings } from '../lib/store-settings.js'
import { getSupabase } from '../lib/supabase.js'

const router = Router()

type CategoryJoin = {
  id: string
  name: string
  slug: string
  parent_id: string | null
}

type ProductRow = {
  id: string
  name: string
  slug: string
  sku: string | null
  description: string
  short_description: string
  category_id: string | null
  image_url: string | null
  images: unknown
  video_url: string | null
  price: number | string
  sale_price: number | string | null
  cost_price: number | string | null
  stock: number
  stock_status: string
  low_stock_threshold: number
  allow_backorders: boolean
  status: string
  sizes: unknown
  colors: unknown
  features: unknown
  highlights: unknown
  details: unknown
  fabric_care: unknown
  brand: string
  material: string
  gender: string
  return_policy: string
  is_new: boolean
  is_best_seller: boolean
  show_in_home: boolean
  meta_title: string
  meta_description: string
  meta_keywords: string
  sort_order: number
  created_at: string
  rating?: number | string
  review_count?: number
  sold_count?: number
  viewing_count?: number
  fake_reviews?: unknown
  categories?: CategoryJoin | CategoryJoin[] | null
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

function asVideos(videos: unknown, videoUrl?: string | null): string[] {
  const fromCol = asStringArray(videos)
  if (fromCol.length) return unique(fromCol)
  const raw = String(videoUrl || '').trim()
  if (!raw) return []
  if (raw.startsWith('[')) {
    try {
      return unique(asStringArray(JSON.parse(raw)))
    } catch {
      return [raw]
    }
  }
  return [raw]
}

function encodeVideos(list: string[]) {
  const videos = unique(list)
  if (!videos.length) return null
  return videos.length === 1 ? videos[0] : JSON.stringify(videos)
}

function splitOldSizes(list: string[]) {
  const bands: string[] = []
  const letters: string[] = []

  for (const item of list) {
    const combo = item.match(/^(\d+)\s*([A-Za-z]+)$/)
    if (combo) {
      bands.push(combo[1])
      letters.push(combo[2].toUpperCase())
      continue
    }
    if (/^\d+$/.test(item)) {
      bands.push(item)
      continue
    }
    letters.push(item.toUpperCase())
  }

  return { bands: unique(bands), letters: unique(letters) }
}

function asSizeGroups(value: unknown, bands?: unknown, letters?: unknown) {
  if (Array.isArray(bands) || Array.isArray(letters)) {
    return {
      bands: unique(asStringArray(bands)),
      letters: unique(asStringArray(letters)),
    }
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const group = value as { bands?: unknown; letters?: unknown; numbers?: unknown }
    return {
      bands: unique(asStringArray(group.bands || group.numbers)),
      letters: unique(asStringArray(group.letters)),
    }
  }

  return splitOldSizes(asStringArray(value))
}

function readCategoryIds(row: ProductRow): string[] {
  const fromSizes =
    row.sizes && typeof row.sizes === 'object' && !Array.isArray(row.sizes)
      ? asStringArray((row.sizes as { category_ids?: unknown }).category_ids)
      : []
  return unique([row.category_id || '', ...fromSizes])
}

function readPack(value: unknown): { pack_qty: number | null; pack_display: 'unit' | 'pack' | null } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { pack_qty: null, pack_display: null }
  }
  const row = value as { pack_qty?: unknown; pack_display?: unknown }
  const qty = Math.floor(Number(row.pack_qty))
  if (!Number.isFinite(qty) || qty < 2) {
    return { pack_qty: null, pack_display: null }
  }
  return {
    pack_qty: qty,
    pack_display: row.pack_display === 'unit' ? 'unit' : 'pack',
  }
}

function readSizesText(value: unknown, key: 'social_content' | 'ads_content' | 'dropship_url'): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  return String((value as Record<string, unknown>)[key] || '').trim()
}

function linksForIds(ids: string[], all: CategoryJoin[]) {
  return ids
    .map((id) => all.find((item) => item.id === id))
    .filter((item): item is CategoryJoin => Boolean(item))
}

type ReviewItem = {
  name: string
  rating: number
  comment: string
  images: string[]
  created_at?: string
}

function asReviews(value: unknown): ReviewItem[] {
  let next = value
  if (typeof next === 'string') {
    try {
      next = JSON.parse(next)
    } catch {
      return []
    }
  }
  if (!Array.isArray(next)) return []
  return next
    .map((item): ReviewItem | null => {
      if (!item || typeof item !== 'object') return null
      const row = item as {
        name?: unknown
        rating?: unknown
        comment?: unknown
        images?: unknown
        created_at?: unknown
      }
      const comment = String(row.comment || '').trim()
      const name = String(row.name || 'Customer').trim() || 'Customer'
      const images = asStringArray(row.images)
      if (!comment && !images.length) return null
      const review: ReviewItem = {
        name,
        rating: Math.min(5, Math.max(1, Math.round(asNumber(row.rating, 5)))),
        comment,
        images,
      }
      if (row.created_at) review.created_at = String(row.created_at)
      return review
    })
    .filter((item): item is ReviewItem => item !== null)
}

function asColors(value: unknown): { name: string; value: string }[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => {
      if (item && typeof item === 'object' && 'name' in item) {
        const color = item as { name?: unknown; value?: unknown }
        return {
          name: String(color.name || ''),
          value: String(color.value || '#111111'),
        }
      }
      return { name: String(item), value: '#111111' }
    })
    .filter((item) => item.name)
}

function asNumber(value: unknown, fallback = 0) {
  const next = Number(value)
  return Number.isFinite(next) ? next : fallback
}

function roundRating(value: number) {
  return Math.round(value * 10) / 10
}

function statsFromReviews(
  fake: ReviewItem[],
  real: ReviewItem[],
  storedCount = 0,
  storedRating = 0,
) {
  const extra = Math.max(0, storedCount - fake.length)
  const all = [...fake, ...real]
  const review_total = extra + all.length
  if (!review_total) return { rating: 0, review_total: 0 }

  const knownSum = all.reduce((acc, item) => acc + item.rating, 0)
  const extraSum = extra * (storedRating > 0 ? storedRating : 5)
  return {
    rating: roundRating((knownSum + extraSum) / review_total),
    review_total,
  }
}

function asNullableNumber(value: unknown) {
  if (value === null || value === undefined || value === '') return null
  const next = Number(value)
  return Number.isFinite(next) ? next : null
}

function categoryOf(row: ProductRow): CategoryJoin | null {
  if (!row.categories) return null
  return Array.isArray(row.categories) ? row.categories[0] || null : row.categories
}

function mapRow(row: ProductRow, parents: CategoryJoin[]) {
  const categoryIds = readCategoryIds(row)
  const links = linksForIds(categoryIds, parents)
  const category = links[0] || categoryOf(row)
  const parent = category?.parent_id
    ? parents.find((item) => item.id === category.parent_id)
    : null
  const parentSlugs = unique(
    links
      .map((item) =>
        item.parent_id
          ? parents.find((rowItem) => rowItem.id === item.parent_id)?.slug || ''
          : item.slug,
      ),
  )

  const images = asStringArray(row.images)
  const imageUrl = row.image_url || images[0] || null
  const sizeGroups = asSizeGroups(row.sizes)
  const pack = readPack(row.sizes)
  const socialContent = readSizesText(row.sizes, 'social_content')
  const adsContent = readSizesText(row.sizes, 'ads_content')
  const dropshipUrl = readSizesText(row.sizes, 'dropship_url')
  const videos = asVideos((row as ProductRow & { videos?: unknown }).videos, row.video_url)

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    sku: row.sku,
    description: row.description,
    short_description: row.short_description,
    category_id: category?.id || row.category_id,
    category_ids: categoryIds,
    category_links: links,
    category_slugs: unique(links.map((item) => item.slug)),
    parent_slugs: parentSlugs,
    category_name: category?.name ?? null,
    category_slug: category?.slug ?? null,
    parent_category_name: parent?.name ?? null,
    parent_category_slug: parent?.slug ?? null,
    image_url: imageUrl,
    images: imageUrl && !images.includes(imageUrl) ? [imageUrl, ...images] : images,
    videos,
    video_url: videos[0] || null,
    price: asNumber(row.price),
    sale_price: asNullableNumber(row.sale_price),
    cost_price: asNullableNumber(row.cost_price),
    stock: asNumber(row.stock),
    stock_status: row.stock_status,
    low_stock_threshold: asNumber(row.low_stock_threshold, 10),
    allow_backorders: Boolean(row.allow_backorders),
    status: row.status,
    size_bands: sizeGroups.bands,
    size_letters: sizeGroups.letters,
    sizes: unique([...sizeGroups.bands, ...sizeGroups.letters]),
    pack_qty: pack.pack_qty,
    pack_display: pack.pack_display,
    social_content: socialContent,
    ads_content: adsContent,
    dropship_url: dropshipUrl,
    colors: asColors(row.colors),
    features: asStringArray(row.features),
    highlights: asStringArray(row.highlights),
    details: asStringArray(row.details),
    fabric_care: asStringArray(row.fabric_care),
    brand: row.brand,
    material: row.material,
    gender: row.gender,
    return_policy: row.return_policy,
    is_new: Boolean(row.is_new),
    is_best_seller: Boolean(row.is_best_seller),
    show_in_home: Boolean(row.show_in_home),
    meta_title: row.meta_title,
    meta_description: row.meta_description,
    meta_keywords: row.meta_keywords,
    sort_order: asNumber(row.sort_order),
    created_at: row.created_at,
    rating: asNumber(row.rating, 5),
    review_count: asNumber(row.review_count),
    sold_count: asNumber(row.sold_count),
    viewing_count: asNumber(row.viewing_count),
    fake_reviews: asReviews(row.fake_reviews),
  }
}

async function loadParents() {
  const { data, error } = await getSupabase()
    .from('categories')
    .select('id, name, slug, parent_id')

  if (error) throw error
  return (data ?? []) as CategoryJoin[]
}

const productSelect = '*, categories:category_id(id, name, slug, parent_id)'

async function findProductRow(id: string) {
  const supabase = getSupabase()
  const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  if (uuidLike) {
    const byId = await supabase.from('products').select(productSelect).eq('id', id).maybeSingle()
    if (byId.data) return byId.data as ProductRow
  }
  const bySlug = await supabase.from('products').select(productSelect).eq('slug', id).maybeSingle()
  return (bySlug.data ?? null) as ProductRow | null
}

async function loadRealReviews(productId: string) {
  const { data, error } = await getSupabase()
    .from('product_reviews')
    .select('name, rating, comment, images, created_at')
    .eq('product_id', productId)
    .order('created_at', { ascending: false })

  if (error) throw error
  return asReviews(data)
}

async function loadRealReviewsByProduct(productIds: string[]) {
  const map = new Map<string, ReviewItem[]>()
  if (!productIds.length) return map

  const { data, error } = await getSupabase()
    .from('product_reviews')
    .select('product_id, name, rating, comment, images, created_at')
    .in('product_id', productIds)

  if (error) throw error

  for (const row of data ?? []) {
    const id = String((row as { product_id?: string }).product_id || '')
    const parsed = asReviews([row])
    if (!id || !parsed.length) continue
    const list = map.get(id) || []
    list.push(parsed[0])
    map.set(id, list)
  }

  return map
}

async function countLiveViewers(productId: string) {
  const since = new Date(Date.now() - 2 * 60 * 1000).toISOString()
  const { count, error } = await getSupabase()
    .from('product_viewers')
    .select('*', { count: 'exact', head: true })
    .eq('product_id', productId)
    .gte('last_seen', since)

  if (error) return 0
  return count || 0
}

async function withSocial(row: ProductRow, parents: CategoryJoin[]) {
  const item = mapRow(row, parents)
  const realReviews = await loadRealReviews(row.id)
  const liveViewers = await countLiveViewers(row.id)
  const fakeReviews = item.fake_reviews
  const stats = statsFromReviews(
    fakeReviews,
    realReviews,
    item.review_count,
    item.rating,
  )
  return {
    ...item,
    reviews_list: [...fakeReviews, ...realReviews],
    avg_rating: stats.rating,
    review_total: stats.review_total,
    viewing_now: item.viewing_count + liveViewers,
  }
}

async function loadAll() {
  const { data, error } = await getSupabase()
    .from('products')
    .select(productSelect)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false })

  if (error) throw error
  return (data ?? []) as ProductRow[]
}

function payloadFromBody(body: Record<string, unknown>, isCreate = false) {
  const name = String(body?.name || '').trim()
  const slug = slugify(String(body?.slug || name))
  const sku = String(body?.sku || '').trim() || null
  const images = asStringArray(body?.images)
  const imageUrl = (body?.image_url as string) || images[0] || null
  const videos = asStringArray(body?.videos).length
    ? asStringArray(body?.videos)
    : asVideos(null, body?.video_url as string)
  const categoryIds = unique([
    ...asStringArray(body?.category_ids),
    String(body?.category_id || ''),
  ])
  const sizeGroups = asSizeGroups(body?.sizes, body?.size_bands, body?.size_letters)
  const pack = readPack({
    pack_qty: body?.pack_qty,
    pack_display: body?.pack_display,
  })
  const socialContent = String(body?.social_content || '').trim().slice(0, 8000)
  const adsContent = String(body?.ads_content || '').trim().slice(0, 8000)
  const dropshipUrl = String(body?.dropship_url || '').trim().slice(0, 2000)

  const payload: Record<string, unknown> = {
    name,
    slug,
    sku,
    description: String(body?.description || ''),
    short_description: String(body?.short_description || ''),
    category_id: (body?.category_id as string) || categoryIds[0] || null,
    image_url: imageUrl,
    images,
    video_url: encodeVideos(videos),
    price: asNumber(body?.price),
    sale_price: asNullableNumber(body?.sale_price),
    cost_price: asNullableNumber(body?.cost_price),
    stock: asNumber(body?.stock),
    stock_status: String(body?.stock_status || 'In Stock'),
    low_stock_threshold: asNumber(body?.low_stock_threshold, 10),
    allow_backorders: Boolean(body?.allow_backorders),
    status: String(body?.status || 'Active'),
    sizes: {
      ...sizeGroups,
      category_ids: categoryIds,
      ...(pack.pack_qty
        ? { pack_qty: pack.pack_qty, pack_display: pack.pack_display }
        : {}),
      ...(socialContent ? { social_content: socialContent } : {}),
      ...(adsContent ? { ads_content: adsContent } : {}),
      ...(dropshipUrl ? { dropship_url: dropshipUrl } : {}),
    },
    colors: asColors(body?.colors),
    features: asStringArray(body?.features),
    highlights: asStringArray(body?.highlights),
    details: asStringArray(body?.details),
    fabric_care: asStringArray(body?.fabric_care),
    brand: String(body?.brand || 'FemaleBazaar'),
    material: String(body?.material || ''),
    gender: String(body?.gender || 'Female'),
    return_policy: String(body?.return_policy || '7 Days Easy Return'),
    is_new: body?.is_new !== false,
    is_best_seller: Boolean(body?.is_best_seller),
    show_in_home: Boolean(body?.show_in_home),
    meta_title: String(body?.meta_title || ''),
    meta_description: String(body?.meta_description || ''),
    meta_keywords: String(body?.meta_keywords || ''),
    sort_order: asNumber(body?.sort_order),
    rating: Math.min(5, Math.max(1, asNumber(body?.rating, 5))),
    review_count: asNumber(body?.review_count),
    sold_count: asNumber(body?.sold_count),
    viewing_count: asNumber(body?.viewing_count),
    fake_reviews: asReviews(body?.fake_reviews),
  }

  if (!isCreate) {
    payload.updated_at = new Date().toISOString()
  }

  return payload
}

function isAdminRequest(req: { query?: Record<string, unknown> }) {
  return String(req.query?.admin || '') === '1'
}

function publicProduct<T extends Record<string, unknown>>(item: T) {
  const next = { ...item }
  delete next.dropship_url
  delete next.social_content
  delete next.ads_content
  return next
}

router.get('/', async (req, res) => {
  try {
    const [rows, parents] = await Promise.all([loadAll(), loadParents()])
    const status = String(req.query.status || '')
    const categoryId = String(req.query.category_id || '')
    const categorySlug = String(req.query.category_slug || '')
    const subSlug = String(req.query.sub_slug || '')

    let filtered = rows
    if (status) filtered = filtered.filter((item) => item.status === status)
    if (categoryId) {
      const childIds = parents
        .filter((item) => item.parent_id === categoryId)
        .map((item) => item.id)
      filtered = filtered.filter((item) => {
        const ids = readCategoryIds(item)
        return ids.includes(categoryId) || ids.some((id) => childIds.includes(id))
      })
    }

    const items = filtered.map((row) => mapRow(row, parents))
    const bySlug = items.filter((item) => {
      if (subSlug) return item.category_slugs.includes(subSlug)
      if (categorySlug) {
        return (
          item.category_slugs.includes(categorySlug) ||
          item.parent_slugs.includes(categorySlug)
        )
      }
      return true
    })

    const realByProduct = await loadRealReviewsByProduct(bySlug.map((item) => item.id))
    const withReviews = bySlug.map((item) => {
      const stats = statsFromReviews(
        item.fake_reviews,
        realByProduct.get(item.id) || [],
        item.review_count,
        item.rating,
      )
      return {
        ...item,
        reviews_list: [...(item.fake_reviews || []), ...(realByProduct.get(item.id) || [])],
        avg_rating: stats.rating,
        review_total: stats.review_total,
      }
    })

    res.json({
      items: isAdminRequest(req) ? withReviews : withReviews.map((item) => publicProduct(item)),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load products'
    res.status(500).json({ error: message })
  }
})

router.get('/:id', async (req, res) => {
  try {
    const row = await findProductRow(String(req.params.id || ''))
    if (!row) {
      res.status(404).json({ error: 'Product not found' })
      return
    }

    const item = await withSocial(row, parents)
    res.json({ item: isAdminRequest(req) ? item : publicProduct(item) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load product'
    res.status(500).json({ error: message })
  }
})

router.post('/', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim()
    if (!name) {
      res.status(400).json({ error: 'Product name is required' })
      return
    }

    const slug = slugify(String(req.body?.slug || name))
    if (!slug) {
      res.status(400).json({ error: 'Valid slug is required' })
      return
    }

    const payload = payloadFromBody(req.body, true)
    const { data, error } = await getSupabase()
      .from('products')
      .insert(payload)
      .select(productSelect)
      .single()

    if (error) {
      if (error.code === '23505') {
        res.status(409).json({ error: 'This slug or SKU is already used' })
        return
      }
      throw error
    }

    const parents = await loadParents()
    res.status(201).json({ item: mapRow(data as ProductRow, parents) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create product'
    res.status(500).json({ error: message })
  }
})

router.patch('/:id', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim()
    if (!name) {
      res.status(400).json({ error: 'Product name is required' })
      return
    }

    const payload = payloadFromBody(req.body, false)
    const { data, error } = await getSupabase()
      .from('products')
      .update(payload)
      .eq('id', req.params.id)
      .select(productSelect)
      .single()

    if (error) {
      if (error.code === '23505') {
        res.status(409).json({ error: 'This slug or SKU is already used' })
        return
      }
      throw error
    }
    if (!data) {
      res.status(404).json({ error: 'Product not found' })
      return
    }

    const parents = await loadParents()
    res.json({ item: mapRow(data as ProductRow, parents) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update product'
    res.status(500).json({ error: message })
  }
})

router.post('/:id/reviews', async (req, res) => {
  try {
    const row = await findProductRow(String(req.params.id || ''))
    if (!row) {
      res.status(404).json({ error: 'Product not found' })
      return
    }

    const store = await loadStoreSettings()
    if (!store.productReviews) {
      res.status(403).json({ error: 'Reviews are turned off' })
      return
    }

    const customer = await getCustomerFromRequest(req)
    if (!customer) {
      res.status(401).json({ error: 'Login after buying this product to leave a review' })
      return
    }

    const bought = await customerPurchasedProduct(customer, row.id)
    if (!bought) {
      res.status(403).json({ error: 'You can review a product only after buying it' })
      return
    }

    const already = await customerReviewedProduct(customer, row.id)
    if (already) {
      res.status(409).json({ error: 'You already reviewed this product' })
      return
    }

    const comment = String(req.body?.comment || '').trim()
    const name = customer.name || String(req.body?.name || 'Customer').trim() || 'Customer'
    const images = asStringArray(req.body?.images)
    if (!comment && !images.length) {
      res.status(400).json({ error: 'Review comment or image is required' })
      return
    }

    const payload = {
      product_id: row.id,
      name,
      rating: Math.min(5, Math.max(1, Math.round(asNumber(req.body?.rating, 5)))),
      comment,
      images,
    }

    const { data, error } = await getSupabase()
      .from('product_reviews')
      .insert(payload)
      .select('name, rating, comment, images, created_at')
      .single()

    if (error) throw error
    res.status(201).json({ item: asReviews([data])[0] })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to save review'
    res.status(500).json({ error: message })
  }
})

router.post('/:id/view', async (req, res) => {
  try {
    const row = await findProductRow(String(req.params.id || ''))
    if (!row) {
      res.status(404).json({ error: 'Product not found' })
      return
    }

    const viewerId = String(req.body?.viewer_id || '').trim() || `anon-${Date.now()}`
    const supabase = getSupabase()
    const { error } = await supabase.from('product_viewers').upsert({
      product_id: row.id,
      viewer_id: viewerId,
      last_seen: new Date().toISOString(),
    })
    if (error) throw error

    const liveViewers = await countLiveViewers(row.id)
    res.json({ viewing_now: asNumber(row.viewing_count) + liveViewers })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update viewing'
    res.status(500).json({ error: message })
  }
})

router.delete('/:id', async (req, res) => {
  try {
    const { error } = await getSupabase().from('products').delete().eq('id', req.params.id)
    if (error) throw error
    res.json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete product'
    res.status(500).json({ error: message })
  }
})

export default router
