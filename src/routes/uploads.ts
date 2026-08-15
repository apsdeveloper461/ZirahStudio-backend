import { Router } from 'express'
import { getStorageBucket, getSupabase } from '../lib/supabase.js'

const router = Router()

const allowedTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
])

function safeName(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

router.post('/', async (req, res) => {
  try {
    const fileName = String(req.body?.fileName || 'image.png')
    const contentType = String(req.body?.contentType || '')
    const data = String(req.body?.data || '')

    if (!data) {
      res.status(400).json({ error: 'Image data is missing' })
      return
    }
    if (!allowedTypes.has(contentType)) {
      res.status(400).json({ error: 'Only PNG, JPG, WEBP, GIF or SVG images are allowed' })
      return
    }

    const buffer = Buffer.from(data, 'base64')
    if (!buffer.length) {
      res.status(400).json({ error: 'Image could not be read' })
      return
    }
    if (buffer.length > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'Image must be 8MB or smaller' })
      return
    }

    const bucket = getStorageBucket()
    const supabase = getSupabase()
    await supabase.storage.updateBucket(bucket, { public: true }).catch(() => undefined)

    const folder = String(req.body?.folder || 'categories')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '')
      || 'categories'
    const path = `${folder}/${Date.now()}-${safeName(fileName)}`
    const { error } = await supabase.storage.from(bucket).upload(path, buffer, {
      contentType,
      upsert: true,
    })

    if (error) throw error

    const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path)
    res.status(201).json({ url: pub.publicUrl, path })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to upload image'
    res.status(500).json({ error: message })
  }
})

export default router
