import { inflateRawSync } from 'node:zlib'

function readZipEntries(buf: Buffer) {
  const entries = new Map<string, Buffer>()
  // Locate End of Central Directory record (signature 0x06054b50)
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd === -1) throw new Error('Invalid XLSX archive (missing EOCD)')

  const cdOffset = buf.readUInt32LE(eocd + 16)
  const cdCount = buf.readUInt16LE(eocd + 10)
  let pos = cdOffset
  for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break
    const method = buf.readUInt16LE(pos + 10)
    const compSize = buf.readUInt32LE(pos + 20)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localOffset = buf.readUInt32LE(pos + 42)
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
    pos += 46 + nameLen + extraLen + commentLen

    if (localOffset + 30 > buf.length) continue
    const localNameLen = buf.readUInt16LE(localOffset + 26)
    const localExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const raw = buf.subarray(dataStart, dataStart + compSize)
    if (method === 0) {
      entries.set(name, raw)
    } else if (method === 8) {
      entries.set(name, inflateRawSync(raw, { maxOutputLength: 16 * 1024 * 1024 }))
    }
  }
  return entries
}

function decodeXmlEntities(text: string) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}

function colRefToIndex(ref: string) {
  const letters = ref.replace(/\d+$/, '')
  let idx = 0
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64)
  }
  return idx - 1
}

function parseSharedStrings(xml: string) {
  const strings: Array<string> = []
  const siRegex = /<(?:[a-zA-Z0-9_]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?si>/g
  let match: RegExpExecArray | null
  while ((match = siRegex.exec(xml)) !== null) {
    const body = match[1]
    const parts: Array<string> = []
    const tRegex = /<(?:[a-zA-Z0-9_]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?t>/g
    let tm: RegExpExecArray | null
    while ((tm = tRegex.exec(body)) !== null) {
      parts.push(decodeXmlEntities(tm[1]))
    }
    strings.push(parts.join(''))
  }
  return strings
}

function parseSheetRows(
  xml: string,
  sharedStrings: ReadonlyArray<string>,
) {
  const rows: Array<Array<string>> = []
  const rowRegex = /<(?:[a-zA-Z0-9_]+:)?row\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?row>/g
  let rm: RegExpExecArray | null
  while ((rm = rowRegex.exec(xml)) !== null) {
    const row: Array<string> = []
    const cellRegex = /<(?:[a-zA-Z0-9_]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?c>)/g
    let cm: RegExpExecArray | null
    while ((cm = cellRegex.exec(rm[1])) !== null) {
      const attrs = cm[1]
      const body = cm[2] ?? ''
      const refMatch = /\br="([A-Z]+\d+)"/.exec(attrs)
      const typeMatch = /\bt="([^"]+)"/.exec(attrs)
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : row.length
      const cellType = typeMatch?.[1]

      let value = ''
      if (cellType === 's') {
        const vm = /<(?:[a-zA-Z0-9_]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?v>/.exec(body)
        if (vm) value = sharedStrings[Number(vm[1])] ?? ''
      } else if (cellType === 'inlineStr') {
        const tm = /<(?:[a-zA-Z0-9_]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?t>/.exec(body)
        if (tm) value = decodeXmlEntities(tm[1])
      } else {
        const vm = /<(?:[a-zA-Z0-9_]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?v>/.exec(body)
        if (vm) value = decodeXmlEntities(vm[1])
      }
      while (row.length < colIdx) row.push('')
      row[colIdx] = value.trim()
    }
    if (row.some((cell) => cell.length > 0)) rows.push(row)
  }
  return rows
}

function normHeader(h: string) {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * Parses the first worksheet of a base64-encoded `.xlsx` workbook into a
 * tabular `{ headers, rows }` structure suitable for preset column mapping.
 */
export function parseXlsxTable(
  base64Content: string,
  skipRows = 0,
) {
  const buf = Buffer.from(base64Content.trim(), 'base64')
  const entries = readZipEntries(buf)
  const sstBuf = entries.get('xl/sharedStrings.xml')
  const sharedStrings = sstBuf
    ? parseSharedStrings(sstBuf.toString('utf8'))
    : []

  const sheetNames = [...entries.keys()]
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => {
      const na = Number(/sheet(\d+)\.xml$/.exec(a)?.[1] ?? 0)
      const nb = Number(/sheet(\d+)\.xml$/.exec(b)?.[1] ?? 0)
      return na - nb
    })

  const firstSheet = sheetNames[0]
  if (!firstSheet) {
    return { headers: [], rows: [] }
  }
  const sheetBuf = entries.get(firstSheet)
  if (!sheetBuf) {
    return { headers: [], rows: [] }
  }

  const allRows = parseSheetRows(sheetBuf.toString('utf8'), sharedStrings)
  const offset = Math.max(0, Math.floor(skipRows))
  const sliced = allRows.slice(offset)
  if (sliced.length === 0) {
    return { headers: [], rows: [] }
  }

  const headers = sliced[0].map((h) => h.trim())
  const rows: Array<Record<string, string>> = []
  for (let r = 1; r < sliced.length; r++) {
    const cells = sliced[r]
    const record: Record<string, string> = {}
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c]
      if (header !== undefined && header !== '') {
        record[header] = cells[c] ?? ''
      }
    }
    rows.push(record)
  }

  return { headers, rows }
}

/**
 * Parses a base64-encoded Schwab EAC Equity Details `.xlsx` workbook
 * (which has grant rows followed by nested `Vesting Schedule` sub-tables)
 * into a JSON string accepted by `parseSchwabEacExport(..., 'json')`.
 */
export function parseSchwabXlsxToJson(base64Content: string) {
  const buf = Buffer.from(base64Content.trim(), 'base64')
  const entries = readZipEntries(buf)
  const sstBuf = entries.get('xl/sharedStrings.xml')
  const sharedStrings = sstBuf ? parseSharedStrings(sstBuf.toString('utf8')) : []

  // Collect worksheet XMLs in order (sheet1.xml, sheet2.xml, ...)
  const sheetNames = [...entries.keys()]
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => {
      const na = Number(/sheet(\d+)\.xml$/.exec(a)?.[1] ?? 0)
      const nb = Number(/sheet(\d+)\.xml$/.exec(b)?.[1] ?? 0)
      return na - nb
    })

  const records: Array<Record<string, string>> = []

  for (const sheetPath of sheetNames) {
    const sheetBuf = entries.get(sheetPath)
    if (!sheetBuf) continue
    const rows = parseSheetRows(sheetBuf.toString('utf8'), sharedStrings)
    if (rows.length < 2) continue

    let grantHeaders: Array<string> | null = null
    let currentGrant: Record<string, string> | null = null
    let currentGrantHadVesting = false
    let inVestingSchedule = false
    let vestDateCol = -1
    let vestSharesCol = -1

    const flushGrant = () => {
      if (currentGrant && !currentGrantHadVesting) {
        records.push(currentGrant)
      }
      currentGrant = null
      currentGrantHadVesting = false
    }

    for (const row of rows) {
      const normed = row.map(normHeader)

      // Detect top-level grant header row
      if (normed.includes('awarddate') && normed.includes('symbol')) {
        flushGrant()
        grantHeaders = row
        inVestingSchedule = false
        continue
      }

      if (!grantHeaders) continue

      // Detect "Vesting Schedule" banner row
      if (normed.includes('vestingschedule')) {
        inVestingSchedule = true
        vestDateCol = -1
        vestSharesCol = -1
        continue
      }

      // Detect vesting sub-table header row: "Vest Date", "# of Shares"
      if (
        inVestingSchedule &&
        normed.includes('vestdate') &&
        (normed.includes('ofshares') || normed.includes('shares'))
      ) {
        vestDateCol = normed.indexOf('vestdate')
        vestSharesCol =
          normed.indexOf('ofshares') !== -1
            ? normed.indexOf('ofshares')
            : normed.indexOf('shares')
        continue
      }

      // If we're inside a vesting schedule and this indented row (empty col A) has a vest date + shares
      if (
        inVestingSchedule &&
        currentGrant &&
        !row[0] &&
        vestDateCol >= 0 &&
        vestSharesCol >= 0 &&
        row[vestDateCol] &&
        row[vestSharesCol]
      ) {
        records.push({
          ...currentGrant,
          'Vesting Date': row[vestDateCol],
          'Vesting Quantity': row[vestSharesCol],
        })
        currentGrantHadVesting = true
        continue
      }

      // Otherwise check if this is a new grant row (has Award Date & Symbol in columns 0..1)
      const awardDateIdx = grantHeaders.findIndex((h) => normHeader(h) === 'awarddate')
      const symbolIdx = grantHeaders.findIndex((h) => normHeader(h) === 'symbol')
      if (
        awardDateIdx >= 0 &&
        symbolIdx >= 0 &&
        row[awardDateIdx] &&
        row[symbolIdx]
      ) {
        flushGrant()
        inVestingSchedule = false
        const grant: Record<string, string> = {}
        for (let i = 0; i < grantHeaders.length; i++) {
          const key = grantHeaders[i]
          const val = row[i]
          if (key && val !== undefined && val !== '') {
            grant[key] = val
          }
        }
        // Normalize "Granted" -> "Award Quantity" so parseSchwabEacExport picks it up
        if (grant.Granted && !grant['Award Quantity']) {
          grant['Award Quantity'] = grant.Granted
        }
        currentGrant = grant
      }
    }

    flushGrant()
  }

  if (records.length === 0) {
    throw new Error('לא נמצאו מענקי מניות בקובץ ה־Excel.')
  }

  return JSON.stringify(records)
}
