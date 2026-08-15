import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const DEFAULT_BUCKET = 'femalebazaar'

function getConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '') ?? ''
  const key =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    ''
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || DEFAULT_BUCKET
  const usingSecret = Boolean(
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
  )

  return { url, key, bucket, usingSecret }
}

let supabase: SupabaseClient | null = null

export function getSupabase() {
  if (supabase) return supabase

  const { url, key } = getConfig()
  if (!url || !key) {
    throw new Error('Supabase URL or key missing in .env')
  }

  supabase = createClient(url, key)
  return supabase
}

export function getStorageBucket() {
  return getConfig().bucket
}

async function checkDatabase(client: SupabaseClient) {
  const { error } = await client.from('__connection_check').select('*').limit(1)

  if (!error) return true
  if (error.code === 'PGRST205') return true
  if (error.message?.includes('schema cache')) return true

  return false
}

async function checkBucket(client: SupabaseClient, bucket: string) {
  const { data, error } = await client.storage.getBucket(bucket)
  if (!error && data) return true

  const { data: buckets, error: listError } = await client.storage.listBuckets()
  if (listError || !buckets) return false

  return buckets.some((item) => item.name === bucket)
}

export async function connectSupabase() {
  const { url, key, bucket, usingSecret } = getConfig()

  if (!url || !key) {
    console.log(
      'Supabase Database: not connected (add SUPABASE_URL and key in .env)',
    )
    console.log(
      `Storage bucket "${bucket}": not connected (add SUPABASE_URL and key in .env)`,
    )
    return
  }

  const client = getSupabase()

  let databaseConnected = false
  let bucketConnected = false

  try {
    databaseConnected = await checkDatabase(client)
  } catch {
    databaseConnected = false
  }

  try {
    bucketConnected = await checkBucket(client, bucket)
  } catch {
    bucketConnected = false
  }

  console.log(
    databaseConnected
      ? 'Supabase Database: connected'
      : 'Supabase Database: not connected',
  )
  console.log(
    bucketConnected
      ? `Storage bucket "${bucket}": connected`
      : `Storage bucket "${bucket}": not connected`,
  )

  if (!bucketConnected && !usingSecret) {
    console.log(
      'Hint: add SUPABASE_SECRET_KEY in .env (Supabase > Settings > API Keys > Secret key). Bucket is private (0 policies).',
    )
  }
}
