// What the dashboard (/projects) asks the editor to open, carried in the
// editor's address: /edit (this device's design, as on any visit),
// /edit?project=<id> (a cloud project), /edit?new=blank (a new empty
// design) or /edit?new=<template id> (a new design from a template).
// Plain TypeScript, no React, so both pages can use it and tests
// can check it (editorRequest.test.ts).

export type EditorRequest =
  | { kind: 'device' }
  | { kind: 'project'; id: string }
  | { kind: 'blank' }
  // `id` is a template's id (app/templates/index.ts). It isn't checked
  // here: the editor ignores one it doesn't know.
  | { kind: 'template'; id: string }

const EDITOR_PATH = '/edit'

/** The editor address that opens what was asked for. */
export function editorUrl(request: EditorRequest): string {
  switch (request.kind) {
    case 'device':
      return EDITOR_PATH
    case 'project':
      return `${EDITOR_PATH}?project=${encodeURIComponent(request.id)}`
    case 'blank':
      return `${EDITOR_PATH}?new=blank`
    case 'template':
      return `${EDITOR_PATH}?new=${encodeURIComponent(request.id)}`
  }
}

/**
 * What the editor's address asks for: a cloud project, a new empty design,
 * a new design from a template, or null for none of them (open this
 * device's design, as usual).
 */
export function readEditorRequest(search: string): EditorRequest | null {
  const params = new URLSearchParams(search)
  const id = params.get('project')?.trim()
  if (id) return { kind: 'project', id }
  const start = params.get('new')?.trim()
  if (start === 'blank') return { kind: 'blank' }
  if (start) return { kind: 'template', id: start }
  return null
}

/** The same address with the request removed, everything else kept. */
export function withoutEditorRequest(href: string): string {
  const url = new URL(href)
  url.searchParams.delete('project')
  url.searchParams.delete('new')
  return url.toString()
}
