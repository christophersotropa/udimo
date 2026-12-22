import { useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { assetIdOf } from '../../lib/assets.ts'
import { formatNumber } from '../../lib/numbers.ts'
import { robloxAccess } from '../../auth/account.ts'
import {
  formatRect,
  formatVector2,
  parseRect,
  parseVector2,
} from '../../lib/robloxText.ts'
import { isImageClass, isTextClass } from '../../model/classes.ts'
import { resolveProps } from '../../model/defaults.ts'
import {
  closestWeight,
  FONT_IDS,
  FONTS,
  resolveFontFace,
  WEIGHT_LABELS,
} from '../../model/fonts.ts'
import { isLaidOut } from '../../model/layout.ts'
import { LAYOUT_MODIFIERS } from '../../model/modifiers.ts'
import {
  AUTOMATIC_SIZE,
  enumNames,
  SCROLLING_DIRECTION,
  type FontWeight,
  SCALE_TYPE,
  TEXT_TRUNCATE,
  TEXT_X_ALIGNMENT,
  TEXT_Y_ALIGNMENT,
} from '../../model/enums.ts'
import type { NodeId, Props } from '../../model/types.ts'
import {
  convertUnits,
  deleteSelection,
  duplicateSelection,
} from '../../store/commands.ts'
import { useAuthStore } from '../../store/authStore.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { useRobloxPicture } from '../../store/robloxPictures.ts'
import { uploadPreview, uploadsAvailable } from '../../store/robloxUpload.ts'
import { screenOf, useViewStore } from '../../store/viewStore.ts'
import { MenuItem, MenuSeparator, Popover } from '../ui/Popover.tsx'
import { chooseImageFile, previewFromFile } from '../previewImage.ts'
import { IconButton } from '../ui/Button.tsx'
import { ClassIcon } from './ClassIcon.tsx'
import {
  ColorField,
  Hint,
  NumberField,
  Row,
  Section,
  SectionAction,
  SelectField,
  TextField,
  TextValueField,
  ToggleField,
  UDim2Row,
} from './fields.tsx'
import { CloseIcon, ImageIcon } from './icons.tsx'
import { ModifiersSection } from './ModifiersSection.tsx'
import { StatesSection } from './StatesSection.tsx'
import { looksOf } from '../../model/states.ts'
import { Panel } from './Panel.tsx'
import { PropertyFilter } from './propertyFilter.ts'

// The font dropdown shows names like "Fredoka One", not ids.
const FONT_LABELS = Object.fromEntries(
  FONT_IDS.map((id) => [id, FONTS[id].label]),
)

// "Convert to Scale" / "Convert to Offset" for some elements and
// everything inside them, measured on the device you're viewing, so
// nothing moves there (see model/responsive.ts).
function convert(ids: NodeId[], to: 'scale' | 'offset') {
  convertUnits(useDocumentStore, ids, to, screenOf(useViewStore.getState()))
}

// Shows and edits the selected element's properties, laid out like
// Studio's Properties window.
export function PropertiesPanel() {
  const selection = useDocumentStore((state) => state.selection)
  const selectedId = selection.length === 1 ? selection[0] : null
  // What's typed in "Filter properties". It lives here, above the element,
  // so it stays when you select another one.
  const [query, setQuery] = useState('')

  return (
    <Panel id="properties" title="Properties" padded={false}>
      {selectedId ? (
        <PropertyFilter value={query}>
          {/* key: a different element gets fresh inputs, never leftover
              drafts. */}
          <NodeProperties
            key={selectedId}
            id={selectedId}
            query={query}
            setQuery={setQuery}
          />
        </PropertyFilter>
      ) : selection.length > 1 ? (
        <div className="space-y-2 px-3 py-3">
          <p className="text-body text-ink">{selection.length} selected</p>
          <p className="text-xs text-muted">
            Select one to edit its properties, or convert them all, with
            everything inside:
          </p>
          <div className="flex gap-3">
            <SectionAction onClick={() => convert(selection, 'scale')}>
              Convert to Scale
            </SectionAction>
            <SectionAction onClick={() => convert(selection, 'offset')}>
              Convert to Offset
            </SectionAction>
          </div>
        </div>
      ) : (
        <p className="px-3 py-3 text-xs text-pretty text-muted">
          Select an element to see its properties. Right-click the canvas or the
          Explorer to add one.
        </p>
      )}
    </Panel>
  )
}

function NodeProperties({
  id,
  query,
  setQuery,
}: {
  id: NodeId
  query: string
  setQuery: (query: string) => void
}) {
  const stored = useDocumentStore((state) => state.document.nodes[id])
  // While the animation timeline is open: this element's properties at
  // the playhead (what the canvas shows), and the ones its animation has
  // tracks for, whose changes set keyframes there.
  const posed = useViewStore((state) => state.animationPreview?.pose[id])
  const capture = useDocumentStore((state) => state.keyframeCapture)
  const keyed = useDocumentStore(
    useShallow((state) => {
      const capture = state.keyframeCapture
      const animation =
        capture && state.document.animations?.[capture.animation]
      return animation
        ? animation.tracks
            .filter((t) => t.element === id)
            .map((t) => t.property)
        : []
    }),
  )
  const node = useMemo(
    () =>
      stored && posed
        ? { ...stored, props: { ...stored.props, ...posed } }
        : stored,
    [stored, posed],
  )
  const renameNode = useDocumentStore((state) => state.renameNode)
  const updateProps = useDocumentStore((state) => state.updateProps)
  // Which layout the parent uses, if this element is placed by one.
  const parentLayout = useDocumentStore((state) => {
    if (!isLaidOut(state.document, id)) return null
    const parent = state.document.nodes[state.document.nodes[id].parentId!]
    return LAYOUT_MODIFIERS.find((layout) => parent.modifiers?.[layout]) ?? null
  })
  if (!node) return null

  // Unset properties show their Roblox defaults. Editing one saves it.
  const p = resolveProps(node)
  const set = (props: Props) => updateProps(id, props)
  // The font as it really draws (a weight it has), and its weight list.
  const face = resolveFontFace(p.FontFace)
  const weights: readonly FontWeight[] = FONTS[face.family].weights
  const hasBold = weights.includes('Bold')

  return (
    // @container: the rows size their label column by this box's width
    // (40cqw, see Row in fields.tsx), so every row, however deeply it's
    // indented, gets the same share of the panel and they all line up.
    <div className="@container">
      {/* The element: icon, name (click to edit), class, and a menu. */}
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <ClassIcon className={node.className} />
        <input
          aria-label="Name"
          value={node.name}
          onChange={(event) => renameNode(id, event.target.value)}
          // One visit to the box is one undo step. Leaving it empty would
          // leave the element nameless, so it falls back to its class name.
          onFocus={() => useDocumentStore.getState().beginGroup()}
          onBlur={(event) => {
            if (event.target.value.trim() === '') {
              renameNode(id, node.className)
            }
            useDocumentStore.getState().endGroup()
          }}
          className="-mx-1 min-w-0 flex-1 rounded-sm px-1 text-body font-semibold text-ink outline-none hover:bg-raised focus:bg-raised focus:ring-1 focus:ring-accent"
        />
        <span className="shrink-0 text-xs text-muted">{node.className}</span>
        <Popover
          align="right"
          width="w-56"
          trigger={({ open, toggle }) => (
            <button
              type="button"
              aria-label="More"
              aria-expanded={open}
              onClick={toggle}
              className="rounded px-1 text-muted hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              ⋯
            </button>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                onClick={() => {
                  close()
                  convert([id], 'scale')
                }}
                hint="Grows with the screen; nothing moves now"
              >
                Convert to Scale
              </MenuItem>
              <MenuItem
                onClick={() => {
                  close()
                  convert([id], 'offset')
                }}
                hint="Fixed pixels, as on this device"
              >
                Convert to Offset
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                shortcut="⌘D"
                onClick={() => {
                  close()
                  duplicateSelection(useDocumentStore)
                }}
              >
                Duplicate
              </MenuItem>
              <MenuItem
                danger
                shortcut="⌫"
                onClick={() => {
                  close()
                  deleteSelection(useDocumentStore)
                }}
              >
                Delete
              </MenuItem>
            </>
          )}
        </Popover>
      </div>
      {/* Editing mid-animation: say which changes become keyframes. */}
      {capture && keyed.length > 0 && (
        <p className="border-b border-line bg-select-soft px-3 py-2 text-note text-pretty text-ink">
          At {formatNumber(capture.time)} s in the timeline: changing{' '}
          {keyed.join(', ')} sets a keyframe there. Other properties change the
          design.
        </p>
      )}

      <div className="border-b border-line px-3 py-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter properties"
          aria-label="Filter properties"
          className="h-7 w-full rounded bg-app px-2 text-body text-ink ring-1 ring-line outline-none placeholder:text-muted focus:ring-accent"
        />
      </div>

      <Section
        title="Transform"
        action={
          <SectionAction
            onClick={() => convert([id], 'scale')}
            title="Turn pixel sizes and positions into Scale, so this grows with the screen. Includes everything inside; nothing moves on this device."
          >
            Convert to Scale
          </SectionAction>
        }
      >
        {parentLayout && (
          <Hint warn>
            The parent's {parentLayout} places this, so Position
            {parentLayout === 'UIGridLayout' ? ' and Size are' : ' is'} ignored.
          </Hint>
        )}
        <UDim2Row
          label="Position"
          value={p.Position}
          onChange={(Position) => set({ Position })}
        />
        <UDim2Row
          label="Size"
          startOpen
          value={p.Size}
          onChange={(Size) => set({ Size })}
        />
        <Row label="AutomaticSize">
          <SelectField
            label="AutomaticSize"
            value={p.AutomaticSize}
            options={enumNames(AUTOMATIC_SIZE)}
            onChange={(AutomaticSize) => set({ AutomaticSize })}
          />
        </Row>
        {p.AutomaticSize !== 'None' && (
          <Hint>Grows to fit its contents; Size is the smallest it gets.</Hint>
        )}
        <Row label="AnchorPoint">
          <TextValueField
            label="AnchorPoint"
            value={p.AnchorPoint}
            format={formatVector2}
            parse={parseVector2}
            onChange={(AnchorPoint) => set({ AnchorPoint })}
          />
        </Row>
        <Row label="Rotation">
          <NumberField
            label="Rotation"
            value={p.Rotation}
            onChange={(Rotation) => set({ Rotation })}
          />
        </Row>
        <Row label="ZIndex">
          <NumberField
            label="ZIndex"
            integer
            value={p.ZIndex}
            onChange={(ZIndex) => set({ ZIndex })}
          />
        </Row>
        <Row label="LayoutOrder">
          <NumberField
            label="LayoutOrder"
            integer
            value={p.LayoutOrder}
            onChange={(LayoutOrder) => set({ LayoutOrder })}
          />
        </Row>
      </Section>

      <Section title="Appearance">
        <Row label="BackgroundColor3">
          <ColorField
            label="BackgroundColor3"
            value={p.BackgroundColor3}
            onChange={(BackgroundColor3) => set({ BackgroundColor3 })}
          />
        </Row>
        <Row label="Transparency" name="BackgroundTransparency">
          <NumberField
            label="BackgroundTransparency"
            min={0}
            max={1}
            value={p.BackgroundTransparency}
            onChange={(BackgroundTransparency) =>
              set({ BackgroundTransparency })
            }
          />
        </Row>
        <Row label="BorderSizePixel">
          <NumberField
            label="BorderSizePixel"
            integer
            min={0}
            value={p.BorderSizePixel}
            onChange={(BorderSizePixel) => set({ BorderSizePixel })}
          />
        </Row>
        {/* A border's colour only matters once there is a border. */}
        {p.BorderSizePixel > 0 && (
          <Row label="BorderColor3">
            <ColorField
              label="BorderColor3"
              value={p.BorderColor3}
              onChange={(BorderColor3) => set({ BorderColor3 })}
            />
          </Row>
        )}
        <Row label="ClipsDescendants">
          <ToggleField
            label="ClipsDescendants"
            value={p.ClipsDescendants}
            onChange={(ClipsDescendants) => set({ ClipsDescendants })}
          />
        </Row>
        <Row label="Visible">
          <ToggleField
            label="Visible"
            value={p.Visible}
            onChange={(Visible) => set({ Visible })}
          />
        </Row>
      </Section>

      <ModifiersSection id={id} />
      <StatesSection id={id} />

      {isTextClass(node.className) && (
        <Section title="Text">
          <Row label="Text">
            <TextField
              label="Text"
              value={p.Text}
              onChange={(Text) => set({ Text })}
            />
          </Row>
          <Row label="Font" name="FontFace">
            <SelectField
              label="Font"
              value={p.FontFace.family}
              options={FONT_IDS}
              labels={FONT_LABELS}
              // Keeps the weight if the new font has it, else the closest.
              onChange={(family) =>
                set({
                  FontFace: {
                    ...p.FontFace,
                    family,
                    weight: closestWeight(family, p.FontFace.weight),
                  },
                })
              }
            />
          </Row>
          <Row label="Weight" name="FontFace">
            {/* Only the weights this font has, named the way Studio names
                them. A font with one weight just says so. */}
            {weights.length === 1 ? (
              <span className="px-1.5 text-xs text-muted">
                {WEIGHT_LABELS[weights[0]]}
              </span>
            ) : (
              <SelectField
                label="Font weight"
                value={face.weight}
                options={weights}
                labels={WEIGHT_LABELS}
                onChange={(weight) =>
                  set({ FontFace: { ...p.FontFace, weight } })
                }
              />
            )}
          </Row>
          <Row label="Style" name="FontFace">
            <div className="flex gap-1">
              {/* Bold: switches between Bold and Regular. */}
              <IconButton
                label="Bold"
                active={face.weight === 'Bold'}
                disabled={!hasBold}
                onClick={() =>
                  set({
                    FontFace: {
                      ...p.FontFace,
                      weight: face.weight === 'Bold' ? 'Regular' : 'Bold',
                    },
                  })
                }
              >
                <span className="font-sans text-body font-bold">B</span>
              </IconButton>
              {/* Italic: switches between Italic and Normal. */}
              <IconButton
                label="Italic"
                active={face.style === 'Italic'}
                onClick={() =>
                  set({
                    FontFace: {
                      ...p.FontFace,
                      style: face.style === 'Italic' ? 'Normal' : 'Italic',
                    },
                  })
                }
              >
                <span className="font-serif text-body italic">I</span>
              </IconButton>
            </div>
          </Row>
          <Row label="TextColor3">
            <ColorField
              label="TextColor3"
              value={p.TextColor3}
              onChange={(TextColor3) => set({ TextColor3 })}
            />
          </Row>
          <Row label="TextSize">
            {/* Roblox caps TextSize at 100 */}
            <NumberField
              label="TextSize"
              integer
              min={1}
              max={100}
              value={p.TextSize}
              onChange={(TextSize) => set({ TextSize })}
            />
          </Row>
          <Row label="TextScaled">
            <ToggleField
              label="TextScaled"
              value={p.TextScaled}
              onChange={(TextScaled) => set({ TextScaled })}
            />
          </Row>
          {p.TextScaled && (
            <Hint>
              TextScaled is on, so the text fills its box and TextSize is
              ignored.
            </Hint>
          )}
          <Row label="TextWrapped">
            <ToggleField
              label="TextWrapped"
              value={p.TextWrapped}
              onChange={(TextWrapped) => set({ TextWrapped })}
            />
          </Row>
          <Row label="TextXAlignment">
            <SelectField
              label="TextXAlignment"
              value={p.TextXAlignment}
              options={enumNames(TEXT_X_ALIGNMENT)}
              onChange={(TextXAlignment) => set({ TextXAlignment })}
            />
          </Row>
          <Row label="TextYAlignment">
            <SelectField
              label="TextYAlignment"
              value={p.TextYAlignment}
              options={enumNames(TEXT_Y_ALIGNMENT)}
              onChange={(TextYAlignment) => set({ TextYAlignment })}
            />
          </Row>
          <Row label="TextTransparency">
            <NumberField
              label="TextTransparency"
              min={0}
              max={1}
              value={p.TextTransparency}
              onChange={(TextTransparency) => set({ TextTransparency })}
            />
          </Row>
          <Row label="LineHeight">
            {/* Roblox keeps it between 1 and 3 */}
            <NumberField
              label="LineHeight"
              min={1}
              max={3}
              value={p.LineHeight}
              onChange={(LineHeight) => set({ LineHeight })}
            />
          </Row>
          <Row label="TextTruncate">
            <SelectField
              label="TextTruncate"
              value={p.TextTruncate}
              options={enumNames(TEXT_TRUNCATE)}
              onChange={(TextTruncate) => set({ TextTruncate })}
            />
          </Row>
          <Row label="RichText">
            <ToggleField
              label="RichText"
              value={p.RichText}
              onChange={(RichText) => set({ RichText })}
            />
          </Row>
          {p.RichText && (
            <Hint>
              Style parts of the text with tags: &lt;b&gt;, &lt;i&gt;,
              &lt;u&gt;, &lt;s&gt;, &lt;br/&gt;, &lt;font color="#FFD700"
              size="30"&gt;, &lt;mark&gt;, &lt;uc&gt;.
            </Hint>
          )}
        </Section>
      )}

      {(node.className === 'TextButton' ||
        node.className === 'ImageButton') && (
        <Section title="Button">
          <Row label="AutoButtonColor">
            {/* Only visible in game: the canvas doesn't react to hovering. */}
            <ToggleField
              label="AutoButtonColor"
              value={p.AutoButtonColor}
              onChange={(AutoButtonColor) => set({ AutoButtonColor })}
            />
          </Row>
          {looksOf(node) && p.AutoButtonColor && (
            <Hint>
              Exported off: this button has its own hover and press looks.
            </Hint>
          )}
        </Section>
      )}

      {node.className === 'TextBox' && (
        <Section title="TextBox">
          <Row label="PlaceholderText">
            <TextField
              label="PlaceholderText"
              value={p.PlaceholderText}
              onChange={(PlaceholderText) => set({ PlaceholderText })}
            />
          </Row>
          <Row label="PlaceholderColor3">
            <ColorField
              label="PlaceholderColor3"
              value={p.PlaceholderColor3}
              onChange={(PlaceholderColor3) => set({ PlaceholderColor3 })}
            />
          </Row>
          <Row label="ClearTextOnFocus">
            <ToggleField
              label="ClearTextOnFocus"
              value={p.ClearTextOnFocus}
              onChange={(ClearTextOnFocus) => set({ ClearTextOnFocus })}
            />
          </Row>
        </Section>
      )}

      {isImageClass(node.className) && (
        <Section title="Image">
          <Row label="Image">
            <TextField
              label="Image asset ID"
              value={p.Image}
              onChange={(Image) => set({ Image })}
            />
          </Row>
          <ImageHint
            image={p.Image}
            scaleType={p.ScaleType}
            hasPreview={node.previewImage !== undefined}
          />
          <PreviewRow id={id} previewKey={node.previewImage} />
          <Row label="ImageColor3">
            <ColorField
              label="ImageColor3"
              value={p.ImageColor3}
              onChange={(ImageColor3) => set({ ImageColor3 })}
            />
          </Row>
          <Row label="ImageTransparency">
            <NumberField
              label="ImageTransparency"
              min={0}
              max={1}
              value={p.ImageTransparency}
              onChange={(ImageTransparency) => set({ ImageTransparency })}
            />
          </Row>
          <Row label="ScaleType">
            <SelectField
              label="ScaleType"
              value={p.ScaleType}
              options={enumNames(SCALE_TYPE)}
              onChange={(ScaleType) => set({ ScaleType })}
            />
          </Row>
          {p.ScaleType === 'Tile' && (
            <UDim2Row
              label="TileSize"
              value={p.TileSize}
              onChange={(TileSize) => set({ TileSize })}
            />
          )}
          {p.ScaleType === 'Slice' && (
            <>
              <Row label="SliceCenter">
                <TextValueField
                  label="SliceCenter"
                  value={p.SliceCenter}
                  format={formatRect}
                  parse={parseRect}
                  onChange={(SliceCenter) => set({ SliceCenter })}
                />
              </Row>
              <Row label="SliceScale">
                <NumberField
                  label="SliceScale"
                  min={0}
                  value={p.SliceScale}
                  onChange={(SliceScale) => set({ SliceScale })}
                />
              </Row>
              <SliceHint previewKey={node.previewImage} />
            </>
          )}
        </Section>
      )}

      {node.className === 'CanvasGroup' && (
        <Section title="Group">
          <Row label="GroupTransparency">
            <NumberField
              label="GroupTransparency"
              min={0}
              max={1}
              value={p.GroupTransparency}
              onChange={(GroupTransparency) => set({ GroupTransparency })}
            />
          </Row>
          <Row label="GroupColor3">
            <ColorField
              label="GroupColor3"
              value={p.GroupColor3}
              onChange={(GroupColor3) => set({ GroupColor3 })}
            />
          </Row>
          <Hint>Fades and tints everything in the group as one picture.</Hint>
        </Section>
      )}

      {node.className === 'ScrollingFrame' && (
        <Section title="Scrolling">
          <UDim2Row
            label="CanvasSize"
            value={p.CanvasSize}
            onChange={(CanvasSize) => set({ CanvasSize })}
          />
          <Row label="AutomaticCanvasSize">
            <SelectField
              label="AutomaticCanvasSize"
              value={p.AutomaticCanvasSize}
              options={enumNames(AUTOMATIC_SIZE)}
              onChange={(AutomaticCanvasSize) => set({ AutomaticCanvasSize })}
            />
          </Row>
          {p.AutomaticCanvasSize !== 'None' && (
            <Hint>
              The canvas grows to fit the children; CanvasSize is the smallest
              it gets.
            </Hint>
          )}
          <Row label="ScrollingDirection">
            <SelectField
              label="ScrollingDirection"
              value={p.ScrollingDirection}
              options={enumNames(SCROLLING_DIRECTION)}
              onChange={(ScrollingDirection) => set({ ScrollingDirection })}
            />
          </Row>
          <Row label="ScrollBarThickness">
            <NumberField
              label="ScrollBarThickness"
              integer
              min={0}
              value={p.ScrollBarThickness}
              onChange={(ScrollBarThickness) => set({ ScrollBarThickness })}
            />
          </Row>
          <Row label="Bar color" name="ScrollBarImageColor3">
            <ColorField
              label="ScrollBarImageColor3"
              value={p.ScrollBarImageColor3}
              onChange={(ScrollBarImageColor3) => set({ ScrollBarImageColor3 })}
            />
          </Row>
          <Row label="Bar transparency" name="ScrollBarImageTransparency">
            <NumberField
              label="ScrollBarImageTransparency"
              min={0}
              max={1}
              value={p.ScrollBarImageTransparency}
              onChange={(ScrollBarImageTransparency) =>
                set({ ScrollBarImageTransparency })
              }
            />
          </Row>
        </Section>
      )}
    </div>
  )
}

// Under the Image box: what to paste there, or, once there's a Roblox ID,
// why its picture isn't on the canvas (build 81). One line either way.
function ImageHint({
  image,
  scaleType,
  hasPreview,
}: {
  image: string
  scaleType: Props['ScaleType']
  hasPreview: boolean
}) {
  const assetId = hasPreview ? null : assetIdOf(image)
  const thumbnail = useRobloxPicture(assetId)
  // Plain values from the store: a selector that built a new object each
  // time would look "changed" on every check and re-render forever.
  const status = useAuthStore((state) => state.status)
  const account = useAuthStore((state) => state.account)
  const access =
    status === 'signedIn' || status === 'signedOut'
      ? robloxAccess(account, 'see this image')
      : null // no accounts in this copy, or not known yet
  if (assetId && access && !access.ok) return <Hint>{access.reason}</Hint>
  if (assetId) {
    switch (thumbnail?.state) {
      case 'missing':
        return <Hint warn>Roblox has no image with this ID.</Hint>
      case 'blocked':
        return <Hint warn>Roblox has hidden this image.</Hint>
      case 'failed':
        return <Hint warn>Couldn’t load this image from Roblox.</Hint>
      case 'ready':
        if (scaleType === 'Slice') {
          return (
            <Hint>Slice shows stretched here; a preview shows it exactly.</Hint>
          )
        }
    }
  }
  return (
    <Hint>Paste the image’s Roblox asset ID or link: that’s what exports.</Hint>
  )
}

// A picture from your computer to see on the canvas while the real one
// isn't on Roblox yet (UiNode.previewImage). Preview only: never exported.
function PreviewRow({
  id,
  previewKey,
}: {
  id: NodeId
  previewKey: string | undefined
}) {
  const preview = useDocumentStore((state) =>
    previewKey ? state.document.images?.[previewKey] : undefined,
  )
  const setPreviewImage = useDocumentStore((state) => state.setPreviewImage)
  // Why the last file couldn't be used, if it couldn't.
  const [error, setError] = useState<string | null>(null)
  const choose = () =>
    chooseImageFile(async (file) => setError(await previewFromFile(id, file)))

  return (
    <>
      <Row label="Preview">
        {preview ? (
          <>
            <img
              src={preview.dataUrl}
              alt=""
              className="size-6 shrink-0 rounded-sm bg-app object-contain ring-1 ring-line"
            />
            <button
              type="button"
              onClick={choose}
              title={`${preview.name} (${preview.width} × ${preview.height}) · click to change`}
              className="min-w-0 flex-1 truncate text-left text-xs text-ink hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              {preview.name}
            </button>
            <IconButton
              label="Remove the preview"
              onClick={() => setPreviewImage(id, null)}
              className="size-6"
            >
              <CloseIcon size={12} />
            </IconButton>
          </>
        ) : (
          <button
            type="button"
            aria-label="Choose an image"
            title="Choose an image"
            onClick={choose}
            className="flex h-6 min-w-0 flex-1 items-center justify-center rounded-sm bg-app text-muted ring-1 ring-line hover:text-ink hover:ring-hover focus-visible:outline-2 focus-visible:outline-accent"
          >
            <ImageIcon size={14} />
          </button>
        )}
      </Row>
      {error ? (
        <Hint warn>{error}</Hint>
      ) : (
        <Hint>
          {preview
            ? uploadsAvailable
              ? 'Preview only, not exported.'
              : 'Preview only, not exported. Upload this file to Roblox and paste its ID above.'
            : 'Pick the file from your computer to see it on the canvas (or drop it on the element).'}
        </Hint>
      )}
      {preview && uploadsAvailable && <UploadRow id={id} />}
    </>
  )
}

// Sends the preview picture to your Roblox account and fills in the Image
// box with its new asset ID (build 82, store/robloxUpload.ts). Roblox asks
// for permission in its own window first. While it runs, the button cancels.
function UploadRow({ id }: { id: NodeId }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; warn: boolean } | null>(null)
  const cancel = useRef<AbortController | null>(null)
  const upload = async () => {
    if (busy) {
      cancel.current?.abort()
      return
    }
    cancel.current = new AbortController()
    setBusy(true)
    setNote(null)
    try {
      // Called straight from the click, so Roblox's window may open.
      await uploadPreview(id, cancel.current.signal)
      setNote({ text: 'Uploaded. Roblox is reviewing it.', warn: false })
    } catch (error) {
      setNote({
        text: error instanceof Error ? error.message : 'The upload failed.',
        warn: true,
      })
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Row label="Roblox">
        <button
          type="button"
          onClick={upload}
          className="h-6 rounded-sm bg-app px-2 text-xs text-ink ring-1 ring-line hover:ring-hover focus-visible:outline-2 focus-visible:outline-accent"
        >
          {busy ? 'Uploading… Cancel' : 'Upload preview'}
        </button>
      </Row>
      <Hint warn={note?.warn}>
        {note?.text ??
          'Sends this picture to your Roblox account. Roblox reviews it.'}
      </Hint>
    </>
  )
}

// Under SliceCenter: what its four numbers mean, and the preview
// picture's size to measure them against.
function SliceHint({ previewKey }: { previewKey: string | undefined }) {
  const preview = useDocumentStore((state) =>
    previewKey ? state.document.images?.[previewKey] : undefined,
  )
  return (
    <Hint>
      SliceCenter is the stretchy middle of the image, in its own pixels: left,
      top, right, bottom. Corners and edges keep their size.
      {preview && ` This image is ${preview.width} × ${preview.height}.`}
    </Hint>
  )
}
