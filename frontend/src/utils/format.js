/** Word and text files have no fixed pages, so an estimate (about 400 words a page) is marked with ≈. */
export const pageCount = (d) => d.page_count || (d.word_count ? `≈ ${Math.ceil(d.word_count / 400)}` : '—')

export const BUSY = ['queued', 'processing', 'indexing']
export const fileSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`)
export const dateTime = (s) => (s ? new Date(s).toLocaleString() : '—')
export const percent = (x) => `${(x * 100).toFixed(1)}%`
export const source = (c) => (c.page_number ? `Page ${c.page_number}` : c.section ? `Section: ${c.section}` : 'No page number')
export const readable = (s) => s.replaceAll('_', ' ').toLowerCase()
