/** Hybrid ranking: meaning (cosine similarity) plus exact words (BM25). Mirrors backend/app/services/hybrid.py. */
const words = (text) => text.toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) || []

export function rank(candidates, terms, threshold, topK) {
  const counts = candidates.map((c) => {
    const map = new Map()
    words(c.text).forEach((w) => map.set(w, (map.get(w) || 0) + 1))
    return map
  })
  const lengths = counts.map((c) => [...c.values()].reduce((a, b) => a + b, 0))
  const average = lengths.reduce((a, b) => a + b, 0) / (lengths.length || 1) || 1
  const seen = new Map(terms.map((t) => [t, counts.filter((c) => c.has(t)).length]))
  const scored = counts.map((count, i) => {
    let score = 0
    const found = terms.filter((t) => count.has(t))
    for (const term of found) {
      const tf = count.get(term)
      const idf = Math.log(1 + (candidates.length - seen.get(term) + 0.5) / (seen.get(term) + 0.5))
      score += (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * lengths[i]) / average))
    }
    return { score, found }
  })
  const best = scored.reduce((m, s) => Math.max(m, s.score), 0) || 1
  return candidates.map((c, i) => {
    const coverage = terms.length ? scored[i].found.length / terms.length : 0
    return { ...c, matched: scored[i].found, coverage, rank: c.score + (0.3 * coverage * scored[i].score) / best }
  }).filter((c) => c.score >= threshold || c.coverage === 1)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, topK)
}
