import { Router } from 'express'
import { sendContactReceivedEmail, sendContactReplyEmail } from '../lib/contact-email.js'
import {
  createContactMessage,
  listContactMessages,
  saveContactReply,
  SUBJECT_LABELS,
} from '../lib/contact-messages.js'
import { loadStoreSettings } from '../lib/store-settings.js'

const router = Router()

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

router.get('/', async (_req, res) => {
  try {
    const items = await listContactMessages()
    res.json({ items })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load messages'
    res.status(500).json({ error: message })
  }
})

router.post('/', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim()
    const email = String(req.body?.email || '').trim().toLowerCase()
    const subject = String(req.body?.subject || '').trim()
    const message = String(req.body?.message || '').trim()

    if (!name) {
      res.status(400).json({ error: 'Enter your name' })
      return
    }
    if (!isEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email' })
      return
    }
    if (!SUBJECT_LABELS[subject]) {
      res.status(400).json({ error: 'Select a subject' })
      return
    }
    if (message.length < 8) {
      res.status(400).json({ error: 'Please write a short message' })
      return
    }

    const item = await createContactMessage({ name, email, subject, message })
    const store = await loadStoreSettings()
    try {
      await sendContactReceivedEmail(item, store)
    } catch (mailError) {
      console.error('Contact received email failed:', mailError)
    }

    res.status(201).json({ item, ok: true })
  } catch (error) {
    const next = error instanceof Error ? error.message : 'Could not send message'
    res.status(500).json({ error: next })
  }
})

router.post('/:id/reply', async (req, res) => {
  try {
    const id = String(req.params.id || '')
    const reply = String(req.body?.reply || '').trim()
    if (!reply) {
      res.status(400).json({ error: 'Write a reply' })
      return
    }

    const current = (await listContactMessages()).find((item) => item.id === id)
    if (!current) {
      res.status(404).json({ error: 'Message not found' })
      return
    }

    const store = await loadStoreSettings()
    const sent = await sendContactReplyEmail(current, reply, store)
    if (!sent) {
      res.status(500).json({ error: 'Could not send email. Check Resend settings.' })
      return
    }

    const item = await saveContactReply(id, reply)
    res.json({ item, ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not send reply'
    res.status(500).json({ error: message })
  }
})

export default router
