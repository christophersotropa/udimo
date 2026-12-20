import { type CSSProperties, useMemo } from 'react'
import type { UiDocument } from '../model/types.ts'
import { designPreview, type PreviewShape } from './designPreview.ts'

// Draws a design's picture (designPreview.ts) to fill its parent, which
// must be positioned (`relative`).
//
// The picture is a CSS "container": the unit `cqw` is 1% of its width, so
// corners, outlines and text shrink and grow with the card.
export function DesignPreview({ document }: { document: UiDocument }) {
  const shapes = useMemo(() => designPreview(document), [document])
  return (
    <span
      aria-hidden
      className="absolute inset-0 overflow-hidden"
      style={{ containerType: 'inline-size' }}
    >
      {shapes.map((shape) => (
        <Shape key={shape.id} shape={shape} />
      ))}
    </span>
  )
}

const cqw = (fraction: number) => `${(fraction * 100).toFixed(3)}cqw`
const FLEX_ALIGN = {
  Left: 'flex-start',
  Top: 'flex-start',
  Center: 'center',
  Right: 'flex-end',
  Bottom: 'flex-end',
} as const
const TEXT_ALIGN = { Left: 'left', Center: 'center', Right: 'right' } as const

function Shape({ shape }: { shape: PreviewShape }) {
  const { text } = shape
  const style: CSSProperties = {
    position: 'absolute',
    left: `${shape.left}%`,
    top: `${shape.top}%`,
    width: `${shape.width}%`,
    height: `${shape.height}%`,
    background: shape.background ?? undefined,
    borderRadius: shape.radius ? cqw(shape.radius) : undefined,
    // An outline outside the edges, as the canvas draws a UIStroke.
    boxShadow: shape.outline
      ? `0 0 0 ${cqw(shape.outline.width)} ${shape.outline.color}`
      : undefined,
    rotate: shape.rotation ? `${shape.rotation}deg` : undefined,
    overflow: shape.clips ? 'hidden' : undefined,
    zIndex: shape.zIndex,
  }
  return (
    <span style={style}>
      {text && (
        <span
          className="absolute inset-0 flex"
          style={{
            justifyContent: FLEX_ALIGN[text.alignX],
            alignItems: FLEX_ALIGN[text.alignY],
            textAlign: TEXT_ALIGN[text.alignX],
            color: text.color,
            fontFamily: text.family,
            fontWeight: text.weight,
            fontStyle: text.italic ? 'italic' : undefined,
            fontSize: cqw(text.size),
            lineHeight: 1.15,
            whiteSpace: text.wrapped ? 'pre-wrap' : 'pre',
          }}
        >
          {text.content}
        </span>
      )}
      {shape.children.map((child) => (
        <Shape key={child.id} shape={child} />
      ))}
    </span>
  )
}
