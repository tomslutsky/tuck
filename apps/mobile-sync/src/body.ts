export class InvalidBody extends Error {}

const maxMetadata = 4096
const maxBox = 64 * 1024 * 1024

// Keep both JSON parsing and individual SQLite rows bounded, regardless of
// how the HTTP body is fragmented. Ciphertext is unescaped ASCII hex.
export async function readBody(
  request: Request,
  stage?: (chunk: string) => void,
) {
  if (!request.body) throw new InvalidBody()
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  const marker = crypto.randomUUID()
  let metadata = ''
  let phase: 'prefix' | 'box' | 'suffix' = 'prefix'
  let length = 0
  let pending = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      for (let offset = 0; offset < value.length; offset += 65536) {
        let part = decoder.decode(value.subarray(offset, offset + 65536))
        if (stage && phase === 'prefix') {
          part = metadata + part
          metadata = ''
          const match = /"box"\s*:\s*"/.exec(part)
          if (match) {
            const start = match.index + match[0].length
            metadata = part.slice(0, start) + marker
            part = part.slice(start)
            phase = 'box'
          }
        }
        if (stage && phase === 'box') {
          const end = part.indexOf('"')
          const hex = end < 0 ? part : part.slice(0, end)
          length += hex.length
          if (length > maxBox || /[^a-fA-F0-9]/.test(hex))
            throw new InvalidBody()
          pending += hex
          if (pending.length >= 512 * 1024 || end >= 0) {
            if (pending) stage(pending)
            pending = ''
          }
          if (end >= 0) phase = 'suffix'
          part = end < 0 ? '' : part.slice(end)
        }
        metadata += part
        if (metadata.length > maxMetadata) throw new InvalidBody()
      }
    }
    const data = JSON.parse(metadata)
    if (!data || typeof data !== 'object' || Array.isArray(data))
      throw new InvalidBody()
    if (stage && (data.box !== marker || !length || length % 2))
      throw new InvalidBody()
    return data as Record<string, unknown>
  } catch (error) {
    void reader.cancel().catch(() => {})
    if (error instanceof SyntaxError) throw new InvalidBody()
    throw error
  }
}
