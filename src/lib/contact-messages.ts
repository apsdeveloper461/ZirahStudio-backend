import { randomUUID } from 'node:crypto'
import { readDataJson, writeDataJson } from './data-file.js'
import { getSettingsRow } from './store-settings.js'
import { getSupabase } from './supabase.js'

export type ContactMessage = {
  id: string
  name: string
  email: string
  subject: string
  subjectLabel: string
  message: string
  status: 'New' | 'Replied'
  reply: string
  repliedAt: string | null
  createdAt: string
}

const FILE_NAME = 'contact-messages.json'

export const SUBJECT_LABELS: Record<string, string> = {
  order: 'Order help',
  shipping: 'Shipping',
  returns: 'Returns & exchange',
  size: 'Size guide',
  feedback: 'Feedback',
  other: 'Other',
}

function asMessages(value: unknown): ContactMessage[] {
  if (!Array.isArray(value)) return []
  return value.filter((item) => item && typeof item === 'object') as ContactMessage[]
}

function readFileItems(): ContactMessage[] {
  return asMessages(readDataJson<unknown>(FILE_NAME, []))
}

function writeFileItems(items: ContactMessage[]) {
  writeDataJson(FILE_NAME, items)
}

function mapRow(row: Record<string, unknown>): ContactMessage {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    email: String(row.email || ''),
    subject: String(row.subject || ''),
    subjectLabel:
      String(row.subject_label || '') ||
      SUBJECT_LABELS[String(row.subject || '')] ||
      String(row.subject || ''),
    message: String(row.message || ''),
    status: row.status === 'Replied' ? 'Replied' : 'New',
    reply: String(row.reply || ''),
    repliedAt: row.replied_at ? String(row.replied_at) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  }
}

async function readSettingsItems(): Promise<ContactMessage[] | null> {
  try {
    const row = await getSettingsRow()
    const config = row?.config
    if (!config || typeof config !== 'object') return []
    return asMessages((config as { _contactMessages?: unknown })._contactMessages)
  } catch {
    return null
  }
}

async function writeSettingsItems(items: ContactMessage[]) {
  const row = await getSettingsRow()
  const config =
    row?.config && typeof row.config === 'object' && !Array.isArray(row.config)
      ? (row.config as Record<string, unknown>)
      : {}
  const { error } = await getSupabase()
    .from('store_settings')
    .update({ config: { ...config, _contactMessages: items } })
    .eq('id', 1)
  if (error) throw error
}

export async function listContactMessages(): Promise<ContactMessage[]> {
  try {
    const { data, error } = await getSupabase()
      .from('contact_messages')
      .select('*')
      .order('created_at', { ascending: false })
    if (!error && data) return data.map((row) => mapRow(row as Record<string, unknown>))
  } catch {
    // table may not exist yet
  }

  const fromSettings = await readSettingsItems()
  if (fromSettings) {
    return [...fromSettings].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  return readFileItems().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function createContactMessage(input: {
  name: string
  email: string
  subject: string
  message: string
}): Promise<ContactMessage> {
  const subjectLabel = SUBJECT_LABELS[input.subject] || SUBJECT_LABELS.other
  const item: ContactMessage = {
    id: randomUUID(),
    name: input.name,
    email: input.email,
    subject: input.subject,
    subjectLabel,
    message: input.message,
    status: 'New',
    reply: '',
    repliedAt: null,
    createdAt: new Date().toISOString(),
  }

  try {
    const { data, error } = await getSupabase()
      .from('contact_messages')
      .insert({
        name: item.name,
        email: item.email,
        subject: item.subject,
        message: item.message,
        status: item.status,
        reply: '',
      })
      .select('*')
      .single()
    if (!error && data) return mapRow(data as Record<string, unknown>)
  } catch {
    // fall through
  }

  try {
    const current = (await readSettingsItems()) || []
    await writeSettingsItems([item, ...current])
    return item
  } catch {
    // fall through to file
  }

  writeFileItems([item, ...readFileItems()])
  return item
}

export async function saveContactReply(id: string, reply: string): Promise<ContactMessage | null> {
  const repliedAt = new Date().toISOString()
  try {
    const { data, error } = await getSupabase()
      .from('contact_messages')
      .update({ status: 'Replied', reply, replied_at: repliedAt })
      .eq('id', id)
      .select('*')
      .single()
    if (!error && data) return mapRow(data as Record<string, unknown>)
  } catch {
    // fall through
  }

  const patch = (items: ContactMessage[]) =>
    items.map((item) =>
      item.id === id ? { ...item, status: 'Replied' as const, reply, repliedAt } : item,
    )

  try {
    const current = (await readSettingsItems()) || []
    const next = patch(current)
    const found = next.find((item) => item.id === id) || null
    if (found) {
      await writeSettingsItems(next)
      return found
    }
  } catch {
    // fall through
  }

  const next = patch(readFileItems())
  const found = next.find((item) => item.id === id) || null
  if (found) writeFileItems(next)
  return found
}
