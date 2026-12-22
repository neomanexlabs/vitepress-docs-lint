/**
 * The blocks VitePress renders itself: `:::` containers, code groups, fences
 * and GitHub alerts.
 *
 * They matter to the check in two ways. Their markers are not text, so a tag
 * beside one is an HTML block and not part of a paragraph. And VitePress puts
 * fence languages, code group labels and alert titles in the page unescaped, so
 * a tag in one of them is a real element to Vue. The markup below follows the
 * default markdown options of VitePress 1.6.
 */

import container from 'markdown-it-container'

import { newlines } from './text.js'

/**
 * Receives the output of a block piece by piece.
 *
 * @typedef {Object} Output
 * @property {(html: string, line: number, raw?: boolean) => void} add - Append
 *   HTML that comes from a body line; `raw` marks text the author wrote that is
 *   not escaped
 * @property {(markdown: string, line: number) => void} addInline - Append
 *   inline markdown, rendered
 */

/** Containers with a title, and the title they get when the author gives none. */
const TITLED = { tip: 'TIP', info: 'INFO', warning: 'WARNING', danger: 'DANGER', details: 'Details' }

/** First line of a GitHub alert: its type, then an optional title. */
const ALERT = /^\[!(TIP|NOTE|INFO|IMPORTANT|WARNING|CAUTION|DANGER)\]([^\n\r]*)/i

/** Lines to highlight, given after a fence language (`js{1,3}`). */
const HIGHLIGHTED_LINES = /{[\d,-]+}/

/** A fence language that asks VitePress to leave `{{ }}` live (`js-vue`). */
const LIVE_FENCE = /-vue(?=:|$)/

/**
 * Teach a parser the VitePress blocks.
 *
 * @param {import('markdown-it').default} md - Parser to extend
 */
export function useVitePressBlocks(md) {
  for (const name of [...Object.keys(TITLED), 'v-pre', 'raw', 'code-group']) {
    md.use(container, name)
  }

  md.core.ruler.after('block', 'github-alerts', state => markAlerts(state.tokens))
}

/**
 * Turn every blockquote that starts with an alert marker into an alert, and take
 * the marker out of its text.
 *
 * @param {import('markdown-it').Token[]} tokens - Block tokens, changed in place
 */
function markAlerts(tokens) {
  tokens.forEach((open, start) => {
    if (open.type !== 'blockquote_open') return

    const end = tokens.findIndex((token, idx) =>
      idx > start && token.type === 'blockquote_close' && token.level === open.level)
    const first = tokens.slice(start, end).find(token => token.type === 'inline')
    const match = first?.content.match(ALERT)

    if (!match) return

    const [marker, type, title] = match
    const rest = first.content.slice(marker.length)
    const text = rest.trimStart()
    const line = (first.map ?? open.map)[0]

    first.content = text
    first.map = [line + newlines(rest.slice(0, rest.length - text.length)), line + 1]
    open.type = 'github_alert_open'
    open.meta = { type: type.toLowerCase(), title: title.trim() || type.toUpperCase(), line }
    tokens[end].type = 'github_alert_close'
    tokens[end].tag = 'div'
  })
}

/**
 * The language VitePress takes from a fence info string.
 *
 * @param {string} info - Info string of the fence
 * @returns {string} Language, not escaped
 */
function fenceLanguage(info) {
  return info
    .trim()
    .replace(/=(\d*)/, '')
    .replace(/:(no-)?line-numbers({| |$|=\d*).*/, '')
    .replace(/(-vue|{| ).*$/, '')
    .replace(/^vue-html$/, 'template')
    .replace(/^ansi$/, '')
}

/**
 * The code group tab for a block, if VitePress makes one.
 *
 * @param {import('markdown-it').Token} token - Block token inside the group
 * @returns {{label: string, line: number}|null} The label, not escaped, and the
 *   body line it is written on
 */
function groupTab({ type, tag, info, content, map }) {
  if (type === 'fence' && tag === 'code') {
    const label = info.match(/\[(.*)\]/)?.[1] || fenceLanguage(info) || 'txt'

    return { label, line: map[0] }
  }

  if (type === 'html_block') {
    const label = content.replace(/<!--[^]*?-->/g, '').match(/data-title="(.*?)"/)?.[1]
    const index = content.indexOf(`data-title="${label}"`)

    return label ? { label, line: map[0] + newlines(content.slice(0, Math.max(index, 0))) } : null
  }

  return null
}

/**
 * Render a fence.
 *
 * @type {BlockRule}
 */
function fence(tokens, idx, { output, md }) {
  const { content, map } = tokens[idx]
  const [line] = map
  const info = tokens[idx].info.replace(/\[.*\]/, '')
  const language = fenceLanguage(info)
  const [name] = md.utils.unescapeAll(info.replace(HIGHLIGHTED_LINES, '')).trim().split(/\s+/)

  output.add('<div class="language-', line)
  output.add(language, line, true)
  output.add(' vp-adaptive-theme"><button title="Copy Code" class="copy"></button><span class="lang">', line)
  output.add(language, line, true)
  output.add(`</span><pre${LIVE_FENCE.test(name) ? '' : ' v-pre'}><code>`, line)
  // The content starts on the line below the opening one.
  output.add(md.utils.escapeHtml(content), line + 1)
  output.add('</code></pre>\n</div>', line)
}

/**
 * Render the opening of a code group: one tab per fence in it.
 *
 * @type {BlockRule}
 */
function openCodeGroup(tokens, idx, { output, line, md }) {
  output.add('<div class="vp-code-group vp-adaptive-theme"><div class="tabs">', line)

  for (let i = idx + 1; tokens[i].type !== 'container_code-group_close'; i++) {
    const tab = groupTab(tokens[i])

    if (!tab) continue

    output.add(`<input type="radio"><label data-title="${md.utils.escapeHtml(tab.label)}">`, tab.line)
    output.add(tab.label, tab.line, true)
    output.add('</label>', tab.line)
  }

  output.add('</div><div class="blocks">\n', line)
}

/**
 * Build the rule that opens a container with a title.
 *
 * @param {string} name - Container name
 * @returns {BlockRule} Its rule
 */
function openTitled(name) {
  const [before, after] = name === 'details'
    ? ['<details class="details custom-block"><summary>', '</summary>\n']
    : [`<div class="${name} custom-block"><p class="custom-block-title">`, '</p>\n']

  return (tokens, idx, { output, line }) => {
    output.add(before, line)
    output.addInline(tokens[idx].info.trim().slice(name.length).trim() || TITLED[name], line)
    output.add(after, line)
  }
}

/**
 * Build a rule that always gives the same markup.
 *
 * @param {string} html - The markup
 * @returns {BlockRule} Its rule
 */
function fixed(html) {
  return (tokens, idx, { output, line }) => output.add(html, line)
}

/**
 * Renders one block token.
 *
 * @callback BlockRule
 * @param {import('markdown-it').Token[]} tokens - All block tokens
 * @param {number} idx - Index of the token to render
 * @param {{output: Output, line: number, md: import('markdown-it').default}} page
 *   Where the output goes, the body line of the token, and the parser
 * @returns {void}
 */

/**
 * The rule of each token type VitePress renders its own way.
 *
 * @type {Object<string, BlockRule>}
 */
export const BLOCK_RULES = {
  fence,
  ...Object.fromEntries(Object.keys(TITLED).flatMap(name => [
    [`container_${name}_open`, openTitled(name)],
    [`container_${name}_close`, fixed(name === 'details' ? '</details>\n' : '</div>\n')]
  ])),
  'container_v-pre_open': fixed('<div v-pre>\n'),
  'container_v-pre_close': fixed('</div>\n'),
  container_raw_open: fixed('<div class="vp-raw">\n'),
  container_raw_close: fixed('</div>\n'),
  'container_code-group_open': openCodeGroup,
  'container_code-group_close': fixed('</div></div>\n'),
  github_alert_open(tokens, idx, { output }) {
    const { type, title, line } = tokens[idx].meta

    output.add(`<div class="${type} custom-block github-alert"><p class="custom-block-title">`, line)
    output.add(title, line, true)
    output.add('</p>\n', line)
  }
}
