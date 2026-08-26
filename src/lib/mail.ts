type SendEmailInput = {
  to: string
  subject: string
  html: string
  replyTo?: string
}

function fromAddress() {
  const raw = (process.env.RESEND_FROM || 'FemaleBazaar <noreply@femalebazaar.com>').trim()
  if (raw.includes('<')) return raw
  return `FemaleBazaar <${raw}>`
}

export async function sendEmail({ to, subject, html, replyTo }: SendEmailInput) {
  const apiKey = process.env.RESEND_API_KEY?.trim()
  if (!apiKey) {
    console.warn('RESEND_API_KEY is missing. Order email was not sent.')
    return false
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromAddress(),
      to: [to],
      subject,
      html,
      ...(replyTo ? { reply_to: replyTo } : {}),
    }),
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    console.error('Resend email failed:', res.status, body)
    return false
  }

  return true
}
