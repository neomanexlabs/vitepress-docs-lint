/**
 * Which text of the author causes an error of Vue's parser, found by taking
 * texts out of the page and parsing what is left.
 */

import { templateErrors } from './template.js'
import { blank } from './text.js'
import { MUSTACHE, markupIn, mustachesIn } from './trace.js'

/**
 * How many texts to try for an error before leaving it unexplained. Few errors
 * need more than the nearest ones, and on a page with thousands of tags trying
 * them all would take many seconds.
 */
const NEAREST_TEXTS = 300

/**
 * How many more texts to try once one explains an error. A better cause sits
 * close to an error it causes, so a few are enough, and each costs a parse.
 */
const FURTHER_TRIES = 8

/**
 * How many such tries a page gets in all. A page with more mistakes than this
 * covers is still reported in full, with the cause Vue names for the last ones.
 */
export const FURTHER_TRIES_PER_PAGE = 500

/**
 * The cause of an error reported somewhere else.
 *
 * @typedef {Object} Explanation
 * @property {import('./trace.js').Written} culprit - Text of the author
 * @property {string} html - The page without it
 */

/**
 * The page without a mistake.
 *
 * @param {string} html - Rendered page
 * @param {import('./trace.js').Written} culprit - Text to take out
 * @param {boolean} keepTag - Keep the tag and drop only its attributes, because
 *   the mistake is inside it and its closing tag still needs it
 * @returns {string} HTML of the same length
 */
function without(html, { at, text }, keepTag) {
  const end = text.endsWith('/>') ? '/>' : '>'
  const name = keepTag ? text.match(/^<\/?[^\s/>]+/)[0] : ''
  // A bare `<x` that never ends leaves no room for its `>`.
  const kept = name && name.length + end.length <= text.length
    ? name + blank(text.slice(name.length, -end.length)) + end
    : blank(text)

  return html.slice(0, at) + kept + html.slice(at + text.length)
}

/**
 * Find the tag that crashes the parser. The parser reads forward, so it is the
 * first one it cannot pass.
 *
 * @param {string} html - Rendered page
 * @param {import('./trace.js').Written[]} markup - Markup of the author
 * @returns {Explanation|null} The cause, or null when it is not the author's
 */
function explainCrash(html, markup) {
  const crashesBy = ({ at, text }) =>
    templateErrors(html.slice(0, at + text.length)).some(({ crashed }) => crashed)
  let first = 0
  let last = markup.length

  // A page that crashes at one tag crashes at every later one: search by halves.
  while (first < last) {
    const middle = (first + last) >> 1

    if (crashesBy(markup[middle])) last = middle
    else first = middle + 1
  }

  const culprit = markup[first]

  return culprit ? { culprit, html: without(html, culprit, true) } : null
}

/**
 * Whether a text is a `{{` whose expression holds a tag.
 *
 * @param {string} html - Rendered page
 * @param {import('./trace.js').Written} candidate - Text of the author
 * @returns {boolean} True when it runs over a tag
 */
function runsOverTags(html, { at, text }) {
  if (text !== MUSTACHE) return false

  const end = html.indexOf('}}', at)
  const tag = html.indexOf('<', at)

  return end !== -1 && tag !== -1 && tag < end
}

/**
 * Whether a text is a tag that keeps Vue from reading the `{{` inside it.
 *
 * @param {import('./trace.js').Written} candidate - Text of the author
 * @returns {boolean} True for a tag with `v-pre`
 */
function protects({ text }) {
  return /\sv-pre[\s/>]/.test(text)
}

/**
 * Find the text of the author that causes an error.
 *
 * The cause is the text whose removal leaves the fewest errors, which need not
 * be the one Vue names: a stray `</div>` ends a `<section>` early, and Vue blames
 * the `<section>`. When several mistakes share an error no single removal leaves
 * fewer, and the cause is the nearest whose removal makes this error go away.
 *
 * @param {string} html - Rendered page
 * @param {import('./render.js').Chunk[]} chunks - Where the HTML came from
 * @param {import('./template.js').TemplateError[]} errors - Errors of the page
 * @param {import('./template.js').TemplateError} error - The one to explain
 * @param {import('./trace.js').Written|null} named - Text the error is on, which
 *   is the cause unless another one explains more
 * @param {{left: number}} budget - Further tries left for the page, counted down
 * @returns {Explanation|null} The cause, or null when no single text explains it
 */
export function explain(html, chunks, errors, error, named, budget) {
  if (named && budget.left <= 0) return { culprit: named, html: without(html, named, false) }

  const markup = chunks.filter(chunk => chunk.raw).flatMap(chunk => markupIn(html, chunk))

  if (error.crashed) return explainCrash(html, markup)

  const stopped = error.offset >= html.length
  const places = stopped ? [error] : errors.slice(errors.indexOf(error)).slice(0, 4)
  const distance = ({ at }) => Math.min(...places.map(({ offset }) => Math.abs(at - offset)))
  const byDistance = texts => texts
    .map(text => ({ text, away: distance(text) }))
    .sort((a, b) => a.away - b.away)
    .slice(0, NEAREST_TEXTS)
    .map(({ text }) => text)
  const candidates = byDistance([...markup, ...chunks.flatMap(chunk => mustachesIn(html, chunk))])
  // Two removals can look equally good without being so. An expression that runs
  // over tags is a mistake whenever its removal helps, so it goes first. Removing
  // an element with `v-pre` can help only by letting loose the `{{` it protects,
  // which then hides the errors after it, so it goes last.
  const rank = candidate => {
    if (runsOverTags(html, candidate)) return 0
    if (candidate === named) return 1

    return protects(candidate) ? 3 : 2
  }
  const ranked = [...(named ? [named] : []), ...candidates.filter(({ at }) => at !== named?.at)]
    .map(candidate => ({ candidate, order: rank(candidate) }))
    .sort((a, b) => a.order - b.order)
    .map(({ candidate }) => candidate)
  let best = null
  let fewest = errors.length
  let shared = null
  let tries = 0

  // A tag that never ends may or may not have a closing tag, so it is both
  // mended and removed.
  const attempts = ranked.flatMap(culprit =>
    culprit.endless === 'tag' ? [[culprit, true], [culprit, false]] : [[culprit, false]])

  for (const [culprit, keepTag] of attempts) {
    if (best && (tries++ === FURTHER_TRIES || budget.left-- <= 0)) break

    const fixed = without(html, culprit, keepTag)

    if (fixed === html) continue

    const left = templateErrors(fixed)
    const gone = !left.some(({ code, offset }) => code === error.code && offset === error.offset)

    if (stopped) {
      if (gone) return { culprit, html: fixed }
      continue
    }

    if (culprit === named && !best || left.length < fewest) {
      best = { culprit, html: fixed }
      fewest = Math.min(fewest, left.length)
    } else if (gone && left.length === errors.length) {
      shared ??= { culprit, html: fixed }
    }

    if (fewest === 0) break
  }

  return best ?? shared
}
