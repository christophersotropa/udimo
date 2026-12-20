// Colours the two code samples on the landing page. The samples are plain
// text in index.html (so they read fine before any script runs); this turns
// that text into HTML with a <span class="..."> around each coloured part.

/** Makes text safe to put inside HTML: & < > become their escaped forms. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function span(kind: string, text: string): string {
  return `<span class="${kind}">${escapeHtml(text)}</span>`
}

/**
 * Walks through `text` with one regular expression (a pattern that matches
 * pieces of text). Each match is passed to `paint`, which returns its HTML;
 * the text between matches is escaped and kept as it is.
 */
function paintMatches(
  text: string,
  pattern: RegExp,
  paint: (match: RegExpExecArray) => string,
): string {
  let html = ''
  let from = 0
  for (const match of text.matchAll(pattern)) {
    html += escapeHtml(text.slice(from, match.index))
    html += paint(match)
    from = match.index + match[0].length
  }
  return html + escapeHtml(text.slice(from))
}

/** An .rbxmx sample: comments, tags with their attributes, and numbers. */
export function highlightXml(text: string): string {
  // In order: a comment, a tag (<Item class="x"> or </Item>), or a number
  // that stands alone between tags.
  const pattern =
    /<!--[\s\S]*?-->|<\/?[\w]+(?:\s+[\w]+="[^"]*")*\s*\/?>|-?\d+(?:\.\d+)?/g
  return paintMatches(text, pattern, (match) => {
    const piece = match[0]
    if (piece.startsWith('<!--')) return span('comment', piece)
    if (!piece.startsWith('<')) return span('number', piece)
    // Inside a tag, the quoted attribute values get the string colour.
    return `<span class="tag-name">${paintMatches(piece, /"[^"]*"/g, (value) =>
      span('string', value[0]),
    )}</span>`
  })
}

/** A Luau sample: comments, strings and numbers. */
export function highlightLuau(text: string): string {
  const pattern = /--[^\n]*|"[^"\n]*"|-?\b\d+(?:\.\d+)?\b/g
  return paintMatches(text, pattern, (match) => {
    const piece = match[0]
    if (piece.startsWith('--')) return span('comment', piece)
    if (piece.startsWith('"')) return span('string', piece)
    return span('number', piece)
  })
}
