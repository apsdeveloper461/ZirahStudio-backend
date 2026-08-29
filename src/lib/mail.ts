import { sendSmtp } from './smtp.js'
import { loadStoreSettings } from './store-settings.js'

type SendEmailInput = {
  to: string
  subject: string
  html: string
  replyTo?: string
}

function fromAddress(raw: string, user: string) {
  const value = (raw || '').trim() || user
  if (value.includes('<')) return value
  return `FemaleBazaar <${value}>`
}

export async function sendEmail({ to, subject, html, replyTo }: SendEmailInput) {
  const user = process.env.SMTP_USER?.trim()
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '')
  if (!user || !pass) {
    console.warn('SMTP_USER or SMTP_PASS is missing. Email was not sent.')
    return false
  }

  let host = process.env.SMTP_HOST?.trim() || ''
  let port = Number(process.env.SMTP_PORT || 0)

  try {
    const store = await loadStoreSettings()
    host = host || store.smtpHost
    port = port || Number(store.smtpPort)
  } catch {
    // Env values are enough when settings are unavailable.
  }

  host = host || 'smtp.gmail.com'
  port = port || 465
  const from = fromAddress(process.env.SMTP_FROM || '', user)

  try {
    await sendSmtp({
      host,
      port,
      user,
      pass,
      from,
      to,
      subject,
      html,
      replyTo,
    })
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('SMTP email failed:', message)
    return false
  }
}
