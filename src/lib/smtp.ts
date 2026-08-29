import { connect as netConnect, type Socket } from 'node:net'
import { connect as tlsConnect, type TLSSocket } from 'node:tls'

type SmtpConfig = {
  host: string
  port: number
  user: string
  pass: string
  from: string
  to: string
  subject: string
  html: string
  replyTo?: string
}

type SmtpSocket = Socket | TLSSocket

function encodeSubject(value: string) {
  if (/^[\x20-\x7e]*$/.test(value)) return value
  return `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`
}

function wrapBase64(value: string) {
  const raw = Buffer.from(value, 'utf8').toString('base64')
  return raw.match(/.{1,76}/g)?.join('\r\n') || raw
}

function parseFrom(from: string) {
  const match = from.match(/<([^>]+)>/)
  return (match?.[1] || from).trim()
}

function readReply(socket: SmtpSocket) {
  return new Promise<{ code: number; text: string }>((resolve, reject) => {
    let buffer = ''

    const onData = (chunk: Buffer | string) => {
      buffer += String(chunk)
      const lines = buffer.split(/\r?\n/)
      if (!lines.length) return
      const lastFull = [...lines].reverse().find((line) => /^\d{3}[\s-]/.test(line))
      if (!lastFull || lastFull[3] === '-') return

      cleanup()
      resolve({
        code: Number(lastFull.slice(0, 3)),
        text: buffer.trim(),
      })
    }

    const onError = (error: Error) => {
      cleanup()
      reject(error)
    }

    const onClose = () => {
      cleanup()
      reject(new Error('SMTP connection closed'))
    }

    const cleanup = () => {
      socket.off('data', onData)
      socket.off('error', onError)
      socket.off('close', onClose)
    }

    socket.on('data', onData)
    socket.once('error', onError)
    socket.once('close', onClose)
  })
}

function writeLine(socket: SmtpSocket, line: string) {
  socket.write(`${line}\r\n`)
}

async function command(socket: SmtpSocket, line?: string) {
  if (line !== undefined) writeLine(socket, line)
  const reply = await readReply(socket)
  if (reply.code >= 400) {
    throw new Error(reply.text || `SMTP error ${reply.code}`)
  }
  return reply
}

function openSocket(host: string, port: number, secure: boolean) {
  return new Promise<SmtpSocket>((resolve, reject) => {
    const socket = secure
      ? tlsConnect({ host, port, servername: host }, () => resolve(socket))
      : netConnect({ host, port }, () => resolve(socket))
    socket.setEncoding('utf8')
    socket.setTimeout(20_000)
    socket.once('error', reject)
    socket.once('timeout', () => {
      socket.destroy()
      reject(new Error('SMTP timeout'))
    })
  })
}

function upgradeTls(socket: Socket, host: string) {
  return new Promise<TLSSocket>((resolve, reject) => {
    const tlsSocket = tlsConnect(
      { socket, host, servername: host },
      () => resolve(tlsSocket),
    )
    tlsSocket.setEncoding('utf8')
    tlsSocket.once('error', reject)
  })
}

function buildMessage(input: SmtpConfig) {
  const fromEmail = parseFrom(input.from)
  const lines = [
    `From: ${input.from.includes('<') ? input.from : `FemaleBazaar <${input.from}>`}`,
    `To: ${input.to}`,
    `Subject: ${encodeSubject(input.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ]
  if (input.replyTo) lines.push(`Reply-To: ${input.replyTo}`)
  const body = wrapBase64(input.html).replace(/^\./gm, '..')
  return `${lines.join('\r\n')}\r\n\r\n${body}\r\n.`
}

export async function sendSmtp(input: SmtpConfig) {
  const secure = input.port === 465
  let socket: SmtpSocket = await openSocket(input.host, input.port, secure)
  try {
    await command(socket)
    await command(socket, `EHLO femalebazaar.com`)

    if (!secure) {
      await command(socket, 'STARTTLS')
      socket = await upgradeTls(socket as Socket, input.host)
      await command(socket, `EHLO femalebazaar.com`)
    }

    await command(socket, 'AUTH LOGIN')
    await command(socket, Buffer.from(input.user, 'utf8').toString('base64'))
    await command(socket, Buffer.from(input.pass, 'utf8').toString('base64'))
    await command(socket, `MAIL FROM:<${parseFrom(input.from)}>`)
    await command(socket, `RCPT TO:<${input.to}>`)
    await command(socket, 'DATA')
    await command(socket, buildMessage(input))
    await command(socket, 'QUIT').catch(() => undefined)
  } finally {
    socket.end()
  }
}
