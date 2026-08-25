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

function fileMeta(body: Record<string, unknown>) {
  const fileName = String(body?.fileName || 'file')
  const contentType = String(body?.contentType || '')
  const isVideo = videoTypes.has(contentType)
  const isImage = imageTypes.has(contentType)
  const folder =
    String(body?.folder || 'categories')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '') || 'categories'
  const path = `${folder}/${Date.now()}-${safeName(fileName)}`
  return { fileName, contentType, isVideo, isImage, folder, path }
}

async function publicFileUrl(path: string) {
  const bucket = getStorageBucket()
  const supabase = getSupabase()
  await supabase.storage.updateBucket(bucket, { public: true }).catch(() => undefined)
  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path)
  return { bucket, supabase, url: pub.publicUrl }
}

router.post('/sign', async (req, res) => {
  try {
    const { contentType, isVideo, isImage, path } = fileMeta(req.body || {})
    if (!isImage && !isVideo) {
      res.status(400).json({
        error: 'Only PNG, JPG, WEBP, GIF, SVG images or MP4, WEBM, MOV videos are allowed',
      })
      return
    }

    const { bucket, supabase, url } = await publicFileUrl(path)
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUploadUrl(path, { upsert: true })

    if (error || !data?.signedUrl) {
      throw error || new Error('Could not create upload URL')
    }

    res.status(201).json({
      signedUrl: data.signedUrl,
      token: data.token,
      path,
      url,
      contentType,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to start upload'
    res.status(500).json({ error: message })
  }
})

router.post('/', async (req, res) => {
  try {
    const { contentType, isVideo, isImage, path } = fileMeta(req.body || {})
    const data = String(req.body?.data || '')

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

    const { bucket, supabase, url } = await publicFileUrl(path)
    const { error } = await supabase.storage.from(bucket).upload(path, buffer, {
      contentType,
      upsert: true,
    })

    if (error) throw error

    res.status(201).json({ url, path })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to upload file'
    res.status(500).json({ error: message })
  }
})

export default router
