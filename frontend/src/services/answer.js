/** Extractive question answering in the browser: it can only point at words that are already in a passage. */
const MODEL = 'Xenova/distilbert-base-cased-distilled-squad'
let model

function reader() {
  model ??= import('@huggingface/transformers')
    .then(({ pipeline }) => pipeline('question-answering', MODEL, { dtype: 'q8' }))
    .catch((error) => { model = undefined; throw new Error(`The answer model could not be loaded: ${error.message}`) })
  return model
}

/** Where the answer sits in the passage, ignoring differences in spacing and capitals. */
export function locate(text, answer) {
  const at = []
  let packed = ''
  for (let i = 0; i < text.length; i++) {
    if (!/\s/.test(text[i])) { packed += text[i].toLowerCase(); at.push(i) }
  }
  const wanted = answer.replace(/\s+/g, '').toLowerCase()
  const start = wanted ? packed.indexOf(wanted) : -1
  return start < 0 ? null : [at[start], at[start + wanted.length - 1] + 1]
}

function sentenceAround(text, start, end) {
  const before = [...text.slice(0, start).matchAll(/[.!?]\s+|\n\s*\n/g)].pop()
  const after = /[.!?](\s|$)|\n\s*\n/.exec(text.slice(end))
  const from = before ? before.index + before[0].length : 0
  const to = after ? end + after.index + 1 : text.length
  return [text.slice(from, start), text.slice(start, end), text.slice(end, to).trimEnd()]
}

export async function findAnswer(question, results) {
  const read = await reader()
  let best = null
  for (const result of results.slice(0, 5)) {
    const output = await read(question, result.text)
    const found = Array.isArray(output) ? output[0] : output
    const place = found && locate(result.text, found.answer)
    if (place && (!best || found.score > best.confidence)) {
      best = { confidence: found.score, result, parts: sentenceAround(result.text, ...place) }
    }
  }
  return best && best.confidence >= 0.05 ? best : null
}
