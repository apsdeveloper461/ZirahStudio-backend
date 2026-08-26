import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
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

const FILE = resolve(process.cwd(), '.data', 'contact-messages.json')

export const SUBJECT_LABELS: Record<string, string> = {
  order: 'Order help',
  shipping: 'Shipping',
  returns: 'Returns & exchange',
  size: 'Size guide',
  feedback: 'Feedback',
  other: 'Other',
}

function readFileItems(): ContactMessage[] {
  if (!existsSync(FILE)) return []
  try {
    const raw = JSON.parse(readFileSync(FILE, 'utf8')) as unknown
    return Array.isArray(raw) ? (raw as ContactMessage[]) : []
  } catch {
    return []
  }
}

function writeFileItems(items: ContactMessage[]) {
  const dir = resolve(process.cwd(), '.data')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  writeFileSync(FILE, JSON.stringify(items, null, 2))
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
    // fall through to file store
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

  const items = readFileItems()
  const next = items.map((item) =>
    item.id === id
      ? { ...item, status: 'Replied' as const, reply, repliedAt }
      : item,
  )
  const found = next.find((item) => item.id === id) || null
  if (found) writeFileItems(next)
  return found
}
