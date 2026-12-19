// A small picture of the design, for the cloud project list.
//
// modern-screenshot copies the canvas's game screen (plain HTML, like the
// rest of the canvas) into an image, fonts included. The copy leaves out
// what only the editor draws: resize and rounding handles, the overlay
// (guides, size badge) and the selection outline.
//
// JPEG, because every browser can make one (Safari can't always make
// WebP); with a solid background it needs no see-through parts.

export const THUMBNAIL_WIDTH = 320

/** The picture as a data URL, or null when the canvas isn't showing. */
export async function captureThumbnail(): Promise<string | null> {
  // The screen at its real game size; the zoom is a transform on it.
  const screen = document.querySelector<HTMLElement>('[data-thumbnail-source]')
  if (!screen) return null // the Logic side is showing
  const width = screen.offsetWidth // offsetWidth ignores the zoom transform
  const height = screen.offsetHeight
  if (width === 0 || height === 0) return null

  // Loaded the first time a picture is taken, so the editor itself opens
  // without it.
  const { domToJpeg } = await import('modern-screenshot')
  return domToJpeg(screen, {
    width,
    height,
    scale: THUMBNAIL_WIDTH / width,
    quality: 0.75,
    // The canvas's own checkerboard sits outside this element, so an empty
    // screen gets its darker square colour instead.
    backgroundColor: '#1d1d1d',
    style: { transform: 'none' }, // at 100%, whatever the zoom
    filter: (node) => !isEditorOnly(node),
    onCloneEachNode: (cloned) => {
      if (cloned instanceof HTMLElement && cloned.dataset.nodeId) {
        cloned.style.outline = 'none' // the selection outline
      }
    },
  })
}

function isEditorOnly(node: Node): boolean {
  if (!(node instanceof HTMLElement)) return false
  const { editorOnly, handleX, radiusX } = node.dataset
  return (
    editorOnly !== undefined || handleX !== undefined || radiusX !== undefined
  )
}
