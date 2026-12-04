// Splits one line of Luau into coloured pieces (tokens) for the code
// preview: comments, strings, keywords, numbers, and everything else.
// Plain TypeScript, no React.
//
// It's a highlighter, not a parser: it only needs to colour the code Udimo
// writes, line by line. That code never has a string or comment running
// across lines (luauString escapes line breaks), so each line can be
// coloured on its own.

export type TokenKind = 'comment' | 'string' | 'keyword' | 'number' | 'plain'

export type Token = { kind: TokenKind; text: string }

const KEYWORDS = new Set([
  'and',
  'break',
  'continue',
  'do',
  'else',
  'elseif',
  'end',
  'false',
  'for',
  'function',
  'if',
  'in',
  'local',
  'nil',
  'not',
  'or',
  'repeat',
  'return',
  'then',
  'true',
  'until',
  'while',
])

// Where the string starting at `start` (on its opening quote) ends: just
// past its closing quote, skipping escaped characters, or the line's end.
function stringEnd(line: string, start: number): number {
  const quote = line[start]
  let i = start + 1
  while (i < line.length && line[i] !== quote) i += line[i] === '\\' ? 2 : 1
  return Math.min(i + 1, line.length)
}

export function highlightLuau(line: string): Token[] {
  const tokens: Token[] = []
  // Adds a piece, joining it to the last one if they're the same kind.
  const push = (kind: TokenKind, text: string) => {
    const last = tokens[tokens.length - 1]
    if (last?.kind === kind) last.text += text
    else tokens.push({ kind, text })
  }

  let i = 0
  while (i < line.length) {
    const rest = line.slice(i)
    if (rest.startsWith('--')) {
      push('comment', rest)
      break
    }
    const char = line[i]
    if (char === '"' || char === "'") {
      const end = stringEnd(line, i)
      push('string', line.slice(i, end))
      i = end
      continue
    }
    // A word: a keyword, or a name. (A digit inside a name, like
    // shopWindow2, is part of the name.)
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest)
    if (word) {
      push(KEYWORDS.has(word[0]) ? 'keyword' : 'plain', word[0])
      i += word[0].length
      continue
    }
    const number = /^\d+(\.\d+)?/.exec(rest)
    if (number) {
      push('number', number[0])
      i += number[0].length
      continue
    }
    push('plain', char)
    i++
  }
  return tokens
}
