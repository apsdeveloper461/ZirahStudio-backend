import { randomUUID } from 'node:crypto'
import { readDataJson, writeDataJson } from './data-file.js'
import { getStorageBucket, getSupabase } from './supabase.js'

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
const STORAGE_PATH = 'app-data/contact-messages.json'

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
  return value.filter(
    (item): item is ContactMessage =>
      Boolean(
        item &&
          typeof item === 'object' &&
          'id' in item &&
          'email' in item &&
          'message' in item,
      ),
  )
}

function mergeMessages(...lists: ContactMessage[][]) {
  const map = new Map<string, ContactMessage>()
  for (const list of lists) {
    for (const item of list) {
      if (!item?.id) continue
      const prev = map.get(item.id)
      if (!prev) {
        map.set(item.id, item)
        continue
      }
      const newer = item.createdAt > prev.createdAt
      const replied = item.status === 'Replied' && prev.status !== 'Replied'
      if (newer || replied) map.set(item.id, item)
    }
  }
  return [...map.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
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

async function readTableItems(): Promise<ContactMessage[]> {
  try {
    const { data, error } = await getSupabase()
      .from('contact_messages')
      .select('*')
      .order('created_at', { ascending: false })
    if (error || !data) return []
    return data.map((row) => mapRow(row as Record<string, unknown>))
  } catch {
    return []
  }
}

async function readStorageItems(): Promise<ContactMessage[]> {
  try {
    const { data, error } = await getSupabase()
      .storage.from(getStorageBucket())
      .download(STORAGE_PATH)
    if (error || !data) return []
    return asMessages(JSON.parse(await data.text()))
  } catch {
    return []
  }
}

async function writeStorageItems(items: ContactMessage[]) {
  const { error } = await getSupabase()
    .storage.from(getStorageBucket())
    .upload(STORAGE_PATH, Buffer.from(JSON.stringify(items, null, 2)), {
      contentType: 'application/json',
      upsert: true,
    })
  if (error) throw error
}

export async function listContactMessages(): Promise<ContactMessage[]> {
  const [table, stored, file] = await Promise.all([
    readTableItems(),
    readStorageItems(),
    Promise.resolve(readFileItems()),
  ])
  return mergeMessages(table, stored, file)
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
    if (!error && data) {
      const mapped = mapRow(data as Record<string, unknown>)
      try {
        await writeStorageItems(mergeMessages(await readStorageItems(), [mapped]))
      } catch {
        // table copy is enough if storage is unavailable
      }
      return mapped
    }
  } catch {
    // fall through to storage
  }

  const next = mergeMessages(await readStorageItems(), readFileItems(), [item])
  await writeStorageItems(next)
  writeFileItems(next)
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
    if (!error && data) {
      const mapped = mapRow(data as Record<string, unknown>)
      try {
        const next = mergeMessages(await readStorageItems(), [mapped])
        await writeStorageItems(next)
      } catch {
        // ignore
      }
      return mapped
    }
  } catch {
    // fall through
  }

  const next = mergeMessages(await readStorageItems(), readFileItems()).map((item) =>
    item.id === id ? { ...item, status: 'Replied' as const, reply, repliedAt } : item,
  )
  const found = next.find((item) => item.id === id) || null
  if (!found) return null
  await writeStorageItems(next)
  writeFileItems(next)
  return found
}
