import { Router } from 'express'
import { getStorageBucket, getSupabase } from '../lib/supabase.js'

const router = Router()

const imageTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
])

const videoTypes = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
])

function safeName(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

router.post('/', async (req, res) => {
  try {
    const fileName = String(req.body?.fileName || 'file')
    const contentType = String(req.body?.contentType || '')
    const data = String(req.body?.data || '')
    const isVideo = videoTypes.has(contentType)
    const isImage = imageTypes.has(contentType)

    if (!data) {
      res.status(400).json({ error: 'File data is missing' })
      return
    }
    if (!isImage && !isVideo) {
      res.status(400).json({
        error: 'Only PNG, JPG, WEBP, GIF, SVG images or MP4, WEBM, MOV videos are allowed',
      })
      return
    }

    const buffer = Buffer.from(data, 'base64')
    if (!buffer.length) {
      res.status(400).json({ error: 'File could not be read' })
      return
    }

    const maxBytes = isVideo ? 25 * 1024 * 1024 : 8 * 1024 * 1024
    if (buffer.length > maxBytes) {
      res.status(400).json({
        error: isVideo ? 'Video must be 25MB or smaller' : 'Image must be 8MB or smaller',
      })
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
    const message = error instanceof Error ? error.message : 'Failed to upload file'
    res.status(500).json({ error: message })
  }
})

export default router
