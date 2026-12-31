/**
 * Minimal scripted SMTP server on 127.0.0.1 for delivery tests: it can refuse, hang up or go silent
 * at any point of the conversation, and counts the message bodies it really received.
 */
import net from 'node:net'

export type FakeSmtpMode =
    | 'ok'
    | 'greet421'
    | 'rcpt451'
    | 'rcpt550-nouser'
    | 'rcpt550-policy'
    | 'close-after-rcpt'
    | 'data554'
    | 'silent-on-data'
    | 'close-after-354'
    | 'dot451'
    | 'dot554'
    | 'silent-after-dot'
    | 'close-after-dot'

export interface FakeSmtp {
    port: number
    /** Full bodies received, one per completed DATA. */
    messages: string[]
    connections: number
    mode: FakeSmtpMode
    close(): Promise<void>
}

export async function startFakeSmtp(initial: FakeSmtpMode = 'ok'): Promise<FakeSmtp> {
    const sockets = new Set<net.Socket>()
    const state = { port: 0, messages: [] as string[], connections: 0, mode: initial } as FakeSmtp

    const server = net.createServer((socket) => {
        state.connections += 1
        sockets.add(socket)
        socket.on('close', () => sockets.delete(socket))
        socket.on('error', () => { })
        const say = (line: string) => socket.write(`${line}\r\n`)
        let buffer = ''
        let inData = false

        if (state.mode === 'greet421') return void socket.end('421 4.3.2 try later\r\n')
        say('220 fake ESMTP')

        socket.on('data', (chunk) => {
            buffer += chunk.toString('latin1')
            if (inData) {
                const end = buffer.indexOf('\r\n.\r\n')
                if (end === -1) return
                state.messages.push(buffer.slice(0, end))
                buffer = ''
                inData = false
                if (state.mode === 'silent-after-dot') return
                if (state.mode === 'close-after-dot') return void socket.destroy()
                if (state.mode === 'dot451') return void say('451 4.3.0 try later')
                if (state.mode === 'dot554') return void say('554 5.7.1 rejected')
                return void say('250 2.0.0 queued as FAKE1')
            }
            let newline: number
            while ((newline = buffer.indexOf('\r\n')) !== -1) {
                const command = buffer.slice(0, newline).toUpperCase()
                buffer = buffer.slice(newline + 2)
                if (command.startsWith('EHLO') || command.startsWith('HELO')) say('250 fake')
                else if (command.startsWith('MAIL')) say('250 ok')
                else if (command.startsWith('RCPT')) {
                    if (state.mode === 'rcpt451') say('451 4.2.1 later')
                    else if (state.mode === 'rcpt550-nouser') say('550 5.1.1 <someone@dest.test> user unknown')
                    else if (state.mode === 'rcpt550-policy') say('550 5.7.1 not wanted')
                    else if (state.mode === 'close-after-rcpt') socket.destroy()
                    else say('250 ok')
                } else if (command === 'DATA') {
                    if (state.mode === 'silent-on-data') return
                    if (state.mode === 'data554') say('554 5.5.0 no')
                    else if (state.mode === 'close-after-354') socket.end('354 go\r\n', () => socket.destroy())
                    else {
                        inData = true
                        say('354 go')
                    }
                } else if (command === 'QUIT') socket.end('221 bye\r\n')
                else say('250 ok')
            }
        })
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    state.port = (server.address() as net.AddressInfo).port
    state.close = () => new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
    })
    return state
}
