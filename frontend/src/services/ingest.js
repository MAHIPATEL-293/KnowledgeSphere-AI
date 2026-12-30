/** Reads a visitor's file in their browser: extract, chunk and pick keywords (mirrors the backend). */
const STOP = new Set(`a about above after again against all almost also although always am among an and another any are around as at be became because become been before being below between both but by can cannot could did do does doing done down during each either else enough etc even ever every few first for from further get give had has have having he her here hers him his how however i if in into is it its itself just last least less made make makes many may me might more most mostly much must my neither never next no nobody none nor not nothing now of off often on once one only onto or other others our ours out over own part per perhaps please put rather re same second see seem seemed seeming seems several she should show since so some someone something sometimes still such take than that the their theirs them then there thereby therefore these they third this those though three through thus to together too toward two under until up upon us use used uses using very via was we well were what whatever when where whether which while who whole whom whose why will with within without would yet you your yours various based like including include includes called different important example page chapter section figure table et al new`.split(' '))
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const wordPattern = (term) => new RegExp(`(?<![\\w-])${escape(term)}(?![\\w-])`, 'g')

const MAX_OCR_PAGES = 20

/** OCR inside the browser (Tesseract). The engine downloads once; the image never leaves the device. */
async function ocrEngine() {
  const { createWorker } = await import('tesseract.js')
  return createWorker('eng')
}

async function pageImage(page) {
  const viewport = page.getViewport({ scale: 2 })
  const canvas = document.createElement('canvas')
  canvas.width = viewport.width
  canvas.height = viewport.height
  await page.render({ canvas, viewport }).promise
  return canvas
}

async function imageUnits(buffer) {
  const engine = await ocrEngine()
  try {
    return [{ page: 1, text: (await engine.recognize(new Blob([buffer]))).data.text }]
  } catch {
    throw new Error('Could not read this image.')
  } finally {
    await engine.terminate()
  }
}

async function pdfUnits(buffer) {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({ data: buffer })
  let engine
  let scanned = 0
  try {
    const pdf = await task.promise
    const units = []
    for (let page = 1; page <= pdf.numPages; page++) {
      const loaded = await pdf.getPage(page)
      const content = await loaded.getTextContent()
      let text = content.items.map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : '')).join('')
      // a page with almost no text is probably a scan
      if (text.trim().length < 20 && scanned < MAX_OCR_PAGES) {
        scanned++
        engine ??= await ocrEngine()
        text = (await engine.recognize(await pageImage(loaded))).data.text || text
      }
      units.push({ page, text })
    }
    return units
  } catch (error) {
    throw new Error(error.name === 'PasswordException' ? 'This PDF is password protected.' : 'Could not read the PDF (it may be damaged).')
  } finally {
    await engine?.terminate()
    await task.destroy()
  }
}

async function docxUnits(buffer) {
  const mammoth = (await import('mammoth')).default
  return [{ page: null, text: (await mammoth.extractRawText({ arrayBuffer: buffer })).value }]
}

function txtUnits(buffer) {
  const bytes = new Uint8Array(buffer)
  const utf16 = (bytes[0] === 255 && bytes[1] === 254) || (bytes[0] === 254 && bytes[1] === 255)
  if (!utf16 && bytes.includes(0)) throw new Error('This looks like a binary file, not plain text.')
  const text = new TextDecoder(utf16 ? (bytes[0] === 255 ? 'utf-16le' : 'utf-16be') : 'utf-8').decode(bytes)
  return text.replace(/\r\n/g, '\n').split('\f').map((part, i) => ({ page: i + 1, text: part }))
}

export async function extract(file, extension) {
  const read = { '.pdf': pdfUnits, '.docx': docxUnits, '.txt': txtUnits, '.png': imageUnits, '.jpg': imageUnits, '.jpeg': imageUnits }[extension]
  if (!read) throw new Error('Only PDF, DOCX, TXT, PNG and JPG are supported')
  const units = (await read(await file.arrayBuffer())).map((u) => ({ ...u, text: u.text.trim() })).filter((u) => u.text)
  if (!units.length) throw new Error('No extractable text found in this file.')
  return units
}

export function chunk(units, size, overlap) {
  const chunks = []
  for (const unit of units) {
    const tokens = unit.text.match(/\S+\s*/g) || []
    for (let start = 0; start < tokens.length; start += size - overlap) {
      const window = tokens.slice(start, start + size)
      chunks.push({
        text: window.join('').trim(), new_text: window.slice(start ? overlap : 0).join('').trim(),
        page_number: unit.page, word_count: window.length,
      })
      if (start + size >= tokens.length) break
    }
  }
  return chunks
}

export function keywords(texts, limit) {
  const tokenised = texts.map((t) => {
    const words = (t.toLowerCase().match(/\b[a-z][a-z-]{2,}\b/g) || []).filter((w) => !STOP.has(w))
    const counts = new Map()
    words.forEach((w, i) => {
      counts.set(w, (counts.get(w) || 0) + 1)
      if (i) counts.set(`${words[i - 1]} ${w}`, (counts.get(`${words[i - 1]} ${w}`) || 0) + 1)
    })
    return counts
  })
  const seen = new Map()
  tokenised.forEach((c) => c.forEach((_, term) => seen.set(term, (seen.get(term) || 0) + 1)))
  const scores = new Map()
  tokenised.forEach((counts) => {
    const row = [...counts].map(([term, n]) => [term, (1 + Math.log(n)) * (Math.log((1 + texts.length) / (1 + seen.get(term))) + 1)])
    const norm = Math.hypot(...row.map((r) => r[1])) || 1
    row.forEach(([term, value]) => scores.set(term, (scores.get(term) || 0) + value / norm))
  })

  const whole = texts.join('\n')
  const lowered = whole.toLowerCase().split(/\s+/).join(' ')
  const picked = []
  for (const [term] of [...scores].sort((a, b) => b[1] - a[1]).slice(0, limit * 6)) {
    const count = (lowered.match(wordPattern(term)) || []).length
    if (!count || term.length > 80 || (term.includes(' ') && count < 2)) continue
    if (picked.some((p) => ` ${p.term} `.includes(` ${term} `) || ` ${term} `.includes(` ${p.term} `)
      || term.replace(/s+$/, '') === p.term.replace(/s+$/, ''))) continue
    picked.push({ term, count, kind: 'keyword' })
    if (picked.length >= limit) break
  }

  const entities = new Map()
  const found = whole.match(/\b[A-Z][A-Z0-9]{1,7}\b/g) || []
  for (const match of whole.match(/\b(?:[A-Z][a-z]+[ \t]+){1,3}[A-Z][a-z]+\b/g) || []) {
    const words = match.split(/\s+/)
    while (words.length && STOP.has(words[0].toLowerCase())) words.shift()
    if (words.length > 1) found.push(words.join(' '))
  }
  found.filter((f) => !STOP.has(f.toLowerCase()) && f.length <= 80).forEach((f) => entities.set(f, (entities.get(f) || 0) + 1))
  const have = new Set(picked.map((p) => p.term))
  let added = 0
  for (const [name, count] of [...entities].sort((a, b) => b[1] - a[1])) {
    if (added >= 5) break
    if (count < 2 || have.has(name.toLowerCase())) continue
    picked.push({ term: name.toLowerCase(), label: name, count, kind: 'entity' })
    have.add(name.toLowerCase())
    added++
  }
  return picked
}
