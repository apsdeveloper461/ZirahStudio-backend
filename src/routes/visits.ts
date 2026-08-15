import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Router } from 'express'
import { getSupabase } from '../lib/supabase.ts'

const router = Router()
const COLORS = ['#e91e63', '#8b5cf6', '#3b82f6', '#f59e0b', '#16a34a']
const FILE = resolve(process.cwd(), '.data', 'site-visits.json')

type VisitRow = {
  path: string
  viewer_id: string
  referrer: string
  source: string
  device: string
  country: string
  created_at: string
}

function missingTable(error: { message?: string; code?: string } | null) {
  const message = String(error?.message || '')
  return (
    error?.code === 'PGRST205' ||
    error?.code === '42P01' ||
    /site_visits/i.test(message) && /does not exist|schema cache/i.test(message)
  )
}

function readFileVisits(): VisitRow[] {
  if (!existsSync(FILE)) return []
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as VisitRow[]
  } catch {
    return []
  }
}

function writeFileVisit(row: VisitRow) {
  const dir = resolve(process.cwd(), '.data')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const rows = [...readFileVisits(), row].slice(-5000)
  writeFileSync(FILE, JSON.stringify(rows))
}

function percent(part: number, total: number) {
  if (!total) return 0
  return Math.round((part / total) * 1000) / 10
}

function deviceFromAgent(agent: string) {
  const value = agent.toLowerCase()
  if (/ipad|tablet/.test(value)) return 'Tablet'
  if (/mobi|iphone|android/.test(value)) return 'Mobile'
  return 'Desktop'
}

function sourceFromReferrer(referrer: string) {
  const value = referrer.toLowerCase()
  if (!value) return 'Direct'
  if (/google|bing|yahoo/.test(value)) return 'Organic Search'
  if (/facebook|instagram|tiktok|twitter|pinterest/.test(value)) return 'Social Media'
  if (/mail|newsletter/.test(value)) return 'Email'
  return 'Referral'
}

function countryFromTimezone(zone: string) {
  if (zone.includes('Karachi')) return 'Pakistan'
  if (zone.includes('Kolkata') || zone.includes('Calcutta')) return 'India'
  if (zone.includes('Dhaka')) return 'Bangladesh'
  if (zone.includes('London')) return 'United Kingdom'
  if (zone.startsWith('America/')) return 'United States'
  if (zone.includes('Dubai')) return 'UAE'
  return 'Pakistan'
}

function lastDays(count: number) {
  const days: { key: string; label: string }[] = []
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - i)
    days.push({
      key: date.toISOString().slice(0, 10),
      label: date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
    })
  }
  return days
}

function durationLabel(seconds: number) {
  const mins = Math.floor(seconds / 60)
  const secs = Math.max(0, Math.round(seconds % 60))
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

router.post('/', async (req, res) => {
  try {
    const path = String(req.body?.path || '/').slice(0, 180) || '/'
    const viewerId = String(req.body?.viewerId || '').trim() || `anon-${Date.now()}`
    const referrer = String(req.body?.referrer || '').slice(0, 300)
    const timezone = String(req.body?.timezone || '')
    const row = {
      path,
      viewer_id: viewerId,
      referrer,
      source: sourceFromReferrer(referrer),
      device: deviceFromAgent(String(req.headers['user-agent'] || '')),
      country: countryFromTimezone(timezone),
    }
    writeFileVisit({ ...row, created_at: new Date().toISOString() })
    const { error } = await getSupabase().from('site_visits').insert(row)
    if (error && !missingTable(error)) {
      // file already saved
    }
    res.status(201).json({ ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not save visit'
    res.status(500).json({ error: message })
  }
})

router.get('/', async (_req, res) => {
  try {
    const supabase = getSupabase()
    const since = new Date()
    since.setDate(since.getDate() - 7)
    const { data, error } = await supabase
      .from('site_visits')
      .select('path, viewer_id, source, device, country, created_at')
      .gte('created_at', since.toISOString())
      .order('created_at', { ascending: false })
      .limit(5000)
    const remote = !error && !missingTable(error) ? (data || []) : []
    const local = readFileVisits().filter((row) => row.created_at >= since.toISOString())
    const seen = new Set(
      remote.map((row) => `${row.created_at}|${row.viewer_id}|${row.path}`),
    )
    const rows = [
      ...remote,
      ...local.filter((row) => !seen.has(`${row.created_at}|${row.viewer_id}|${row.path}`)),
    ] as VisitRow[]
    const unique = new Set(rows.map((row) => row.viewer_id))
    const firstSeen = new Map<string, string>()
    for (const row of [...rows].reverse()) {
      if (!firstSeen.has(row.viewer_id)) firstSeen.set(row.viewer_id, String(row.created_at))
    }
    const returning = [...unique].filter((id) => {
      const first = firstSeen.get(id)
      if (!first) return false
      return rows.filter((row) => row.viewer_id === id).length > 1
    }).length
    const newVisitors = Math.max(0, unique.size - returning)

    const days = lastDays(7)
    const byDay = new Map(days.map((day) => [day.key, { visitors: 0, unique: new Set<string>(), views: 0 }]))
    for (const row of rows) {
      const key = String(row.created_at).slice(0, 10)
      const bucket = byDay.get(key)
      if (!bucket) continue
      bucket.views += 1
      bucket.visitors += 1
      bucket.unique.add(row.viewer_id)
    }

    const pageCounts = new Map<string, number>()
    const sourceCounts = new Map<string, number>()
    const deviceCounts = new Map<string, number>()
    const countryCounts = new Map<string, number>()
    for (const row of rows) {
      pageCounts.set(row.path, (pageCounts.get(row.path) || 0) + 1)
      sourceCounts.set(row.source || 'Direct', (sourceCounts.get(row.source || 'Direct') || 0) + 1)
      deviceCounts.set(row.device || 'Desktop', (deviceCounts.get(row.device || 'Desktop') || 0) + 1)
      countryCounts.set(row.country || 'Pakistan', (countryCounts.get(row.country || 'Pakistan') || 0) + 1)
    }

    const liveSince = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    const liveRows = rows.filter((row) => String(row.created_at) >= liveSince)
    const liveViewers = new Map<string, string>()
    for (const row of liveRows) liveViewers.set(row.viewer_id, row.path)
    const livePages = new Map<string, number>()
    for (const path of liveViewers.values()) {
      livePages.set(path, (livePages.get(path) || 0) + 1)
    }

    const pulse: number[] = []
    for (let i = 11; i >= 0; i -= 1) {
      const from = Date.now() - (i + 1) * 60 * 1000
      const to = Date.now() - i * 60 * 1000
      pulse.push(
        rows.filter((row) => {
          const time = new Date(String(row.created_at)).getTime()
          return time >= from && time < to
        }).length,
      )
    }

    const avgViews = unique.size ? rows.length / unique.size : 0
    const bounce = unique.size
      ? percent(
          [...unique].filter(
            (id) => rows.filter((row) => row.viewer_id === id).length === 1,
          ).length,
          unique.size,
        )
      : 0

    const toSlices = (map: Map<string, number>) => {
      const total = [...map.values()].reduce((sum, value) => sum + value, 0)
      return [...map.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name, value], index) => ({
          name,
          percent: percent(value, total),
          visitors: value,
          color: COLORS[index % COLORS.length],
        }))
    }

    res.json({
      range: `${days[0]?.label || ''} – ${days[days.length - 1]?.label || ''}`,
      kpis: [
        { title: 'Total Visitors', value: String(rows.length), change: 'Last 7 days', up: true },
        { title: 'Unique Visitors', value: String(unique.size), change: 'Last 7 days', up: true },
        { title: 'Page Views', value: String(rows.length), change: 'Last 7 days', up: true },
        { title: 'Sessions', value: String(unique.size), change: 'Viewer sessions', up: true },
        {
          title: 'Avg. Session Duration',
          value: durationLabel(Math.min(600, avgViews * 45)),
          change: 'Estimated',
          up: true,
        },
        { title: 'Bounce Rate', value: `${bounce}%`, change: 'Single-page visits', up: false },
      ],
      series: days.map((day) => ({
        label: day.label,
        value: byDay.get(day.key)?.unique.size || 0,
      })),
      sources: toSlices(sourceCounts),
      devices: toSlices(deviceCounts),
      countries: toSlices(countryCounts),
      newVsReturning: [
        { name: 'New Visitors', percent: percent(newVisitors, unique.size), color: '#e91e63' },
        { name: 'Returning Visitors', percent: percent(returning, unique.size), color: '#8b5cf6' },
      ],
      topPages: [...pageCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([path, views]) => ({ path, views })),
      days: days.map((day) => {
        const bucket = byDay.get(day.key)
        const uniqueCount = bucket?.unique.size || 0
        const views = bucket?.views || 0
        return {
          date: day.label,
          visitors: views,
          unique: uniqueCount,
          sessions: uniqueCount,
          pageViews: views,
          duration: durationLabel(uniqueCount ? Math.min(600, (views / uniqueCount) * 45) : 0),
          bounce: `${percent(Math.max(0, uniqueCount - Math.max(0, views - uniqueCount)), uniqueCount || 1)}%`,
          newVisitors: uniqueCount,
          returning: Math.max(0, views - uniqueCount),
        }
      }),
      live: {
        count: liveViewers.size,
        pages: [...livePages.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([path, count]) => ({ path, count })),
        pulse,
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not load visitors'
    res.status(500).json({ error: message })
  }
})

export default router
