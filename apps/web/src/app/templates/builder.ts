import { color3FromRgb } from '../../lib/color.ts'
import type { FontFace } from '../../model/fonts.ts'
import type {
  ModifierClass,
  ModifierProps,
  NodeId,
  Props,
  UDim2,
  UiDocument,
} from '../../model/types.ts'
import {
  createDocumentStore,
  type ElementClassName,
} from '../../store/documentStore.ts'

// Helpers the templates share, so each template file reads as a list of
// elements. A template is built with a throwaway store, so it follows the
// same rules as any edit made in the editor.

export const rgb = color3FromRgb
export const WHITE = rgb(255, 255, 255)
export const FREDOKA: FontFace = { family: 'FredokaOne', weight: 'Regular' }

/** A UDim2 in pixels only (Offset). */
export const px = (x: number, y: number): UDim2 => ({
  xs: 0,
  xo: x,
  ys: 0,
  yo: y,
})
/** A UDim2 as fractions of the parent (Scale), with optional pixels. */
export const scale = (xs: number, ys: number, xo = 0, yo = 0): UDim2 => ({
  xs,
  xo,
  ys,
  yo,
})

export function createBuilder(name: string) {
  const store = createDocumentStore()
  const { addNode, renameNode, addModifier, updateModifier } = store.getState()
  const root = store.getState().document.rootId
  renameNode(root, name) // also the exported file's name

  /** Adds a named element. */
  function add(
    parent: NodeId,
    className: ElementClassName,
    elementName: string,
    props: Props,
  ): NodeId {
    const id = addNode(parent, className, props)
    renameNode(id, elementName)
    return id
  }
  /** Adds a modifier (UICorner, UIStroke, a layout...) with properties set. */
  function modify<K extends ModifierClass>(
    id: NodeId,
    modifier: K,
    props: ModifierProps[K] = {},
  ) {
    addModifier(id, modifier)
    updateModifier(id, modifier, props)
  }
  /** Rounds an element's corners by this many pixels. */
  const corner = (id: NodeId, pixels: number) =>
    modify(id, 'UICorner', { CornerRadius: { s: 0, o: pixels } })
  /** Makes an element a circle or a pill (a radius of half its side). */
  const round = (id: NodeId) =>
    modify(id, 'UICorner', { CornerRadius: { s: 0.5, o: 0 } })

  return {
    root,
    add,
    modify,
    corner,
    round,
    /** The finished document. */
    document: (): UiDocument => store.getState().document,
  }
}
