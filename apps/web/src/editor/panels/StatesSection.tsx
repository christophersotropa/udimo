import { useEffect } from 'react'
import { resolveProps } from '../../model/defaults.ts'
import { formatUDim2, parseUDim2 } from '../../lib/robloxText.ts'
import {
  canBePressed,
  DEFAULT_STATE_SECONDS,
  type LookName,
  lookStartValue,
  STATE_PROPERTIES,
  stateFits,
  type StateProperty,
  stateSeconds,
  withLookProperty,
} from '../../model/states.ts'
import type { Color3, NodeId, StateProps, UDim2 } from '../../model/types.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { useViewStore } from '../../store/viewStore.ts'
import { SegmentedControl } from '../ui/SegmentedControl.tsx'
import {
  ColorField,
  Hint,
  NumberField,
  Row,
  Section,
  TextValueField,
} from './fields.tsx'
import { CloseIcon } from './icons.tsx'

// Properties' "Hover and press" section: an element's hover look and (a
// button's) pressed look (see model/states.ts). The switch at the top
// picks a look to edit, and the canvas shows the element in it while it's
// picked; Normal shows the element as designed. Each look lists the
// properties it changes, with a box for each, and "Add a property" to
// change another; the transition time is shared by both looks.

type Tab = 'normal' | LookName

const isCentred = ({ x, y }: { x: number; y: number }) => x === 0.5 && y === 0.5

export function StatesSection({ id }: { id: NodeId }) {
  const node = useDocumentStore((state) => state.document.nodes[id])
  const tab: Tab = useViewStore((state) =>
    state.statePreview?.id === id ? state.statePreview.look : 'normal',
  )
  const { setStatePreview } = useViewStore.getState()
  // Picking another element (or this section going away) ends the preview.
  useEffect(() => () => useViewStore.getState().setStatePreview(null), [id])
  if (!node) return null

  const pressable = canBePressed(node.className)
  const anchor = resolveProps(node).AnchorPoint
  const states = node.states
  const { setStates } = useDocumentStore.getState()
  const setProperty = (
    look: LookName,
    name: StateProperty,
    value: StateProps[StateProperty] | undefined,
  ) => setStates(id, withLookProperty(states, look, name, value))

  const counts = (look: LookName) =>
    Object.keys(states?.[look] ?? {}).filter((name) =>
      stateFits(node.className, name as StateProperty),
    ).length
  const summary = (look: LookName) => {
    const n = counts(look)
    return n === 0 ? 'no changes' : `${n} change${n === 1 ? '' : 's'}`
  }

  return (
    <Section title="Hover and press">
      <SegmentedControl<Tab>
        label="Look to edit and preview"
        value={tab === 'pressed' && !pressable ? 'normal' : tab}
        options={[
          { value: 'normal', label: 'Normal' },
          { value: 'hover', label: 'Hover' },
          ...(pressable
            ? [{ value: 'pressed' as const, label: 'Pressed' }]
            : []),
        ]}
        onChange={(next) =>
          setStatePreview(next === 'normal' ? null : { id, look: next })
        }
      />
      {tab === 'normal' || (tab === 'pressed' && !pressable) ? (
        <Hint>
          {pressable
            ? `Hover: ${summary('hover')} · Pressed: ${summary('pressed')}. `
            : `Hover: ${summary('hover')}. `}
          Pick a look to change it; the canvas shows it while it’s picked. The
          game tweens between the looks.
        </Hint>
      ) : (
        <LookFields
          look={tab}
          values={states?.[tab] ?? {}}
          className={node.className}
          onChange={(name, value) => setProperty(tab, name, value)}
          onAdd={(name) =>
            setProperty(tab, name, lookStartValue(node, tab, name))
          }
        />
      )}
      {/* Size grows and shrinks from the AnchorPoint, as in Roblox: from
          the top-left corner unless it's moved. */}
      {tab !== 'normal' && states?.[tab]?.Size && !isCentred(anchor) && (
        <Hint>
          Size changes from the AnchorPoint ({anchor.x}, {anchor.y}). To shrink
          or grow around the middle, set AnchorPoint to 0.5, 0.5.
        </Hint>
      )}
      {states && (
        <Row label="Transition" name="Seconds">
          <NumberField
            label="Transition seconds"
            min={0}
            value={stateSeconds(node)}
            onChange={(seconds) => {
              // The default isn't stored, so the file stays tidy.
              const next = { ...states }
              if (seconds === DEFAULT_STATE_SECONDS) delete next.seconds
              else next.seconds = seconds
              setStates(id, next)
            }}
          />
          <span className="text-note text-muted">s</span>
        </Row>
      )}
      {states && pressable && (
        <Hint>
          AutoButtonColor is off in the export, so Roblox’s own darkening
          doesn’t fight these looks.
        </Hint>
      )}
    </Section>
  )
}

// One look's properties, each with its box and a remove button, then a
// dropdown to add another the element has.
function LookFields({
  look,
  values,
  className,
  onChange,
  onAdd,
}: {
  look: LookName
  values: StateProps
  className: Parameters<typeof stateFits>[0]
  onChange: (
    name: StateProperty,
    value: StateProps[StateProperty] | undefined,
  ) => void
  onAdd: (name: StateProperty) => void
}) {
  const fits = STATE_PROPERTIES.filter((name) => stateFits(className, name))
  const shown = fits.filter((name) => values[name] !== undefined)
  const addable = fits.filter((name) => values[name] === undefined)
  return (
    <>
      {shown.map((name) => (
        <Row key={name} label={name}>
          <LookValue
            name={name}
            value={values[name]!}
            onChange={(value) => onChange(name, value)}
          />
          <button
            type="button"
            aria-label={`Stop changing ${name} on ${look}`}
            title="Remove"
            onClick={() => onChange(name, undefined)}
            className="shrink-0 rounded-sm p-0.5 text-muted hover:bg-hover hover:text-ink"
          >
            <CloseIcon size={12} />
          </button>
        </Row>
      ))}
      {addable.length > 0 && (
        <select
          aria-label={`Add a property to the ${look} look`}
          value=""
          onChange={(event) => onAdd(event.target.value as StateProperty)}
          className="h-6 w-full rounded-sm bg-app px-1.5 text-xs text-muted ring-1 ring-line outline-none hover:ring-hover focus:ring-accent"
        >
          <option value="" disabled>
            {shown.length === 0
              ? `Add a property to change on ${look}…`
              : 'Add a property…'}
          </option>
          {addable.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      )}
    </>
  )
}

// A look property's box, by its type: a colour, a number, or a UDim2.
function LookValue({
  name,
  value,
  onChange,
}: {
  name: StateProperty
  value: NonNullable<StateProps[StateProperty]>
  onChange: (value: NonNullable<StateProps[StateProperty]>) => void
}) {
  if (name === 'Size') {
    return (
      <TextValueField<UDim2>
        label={name}
        value={value as UDim2}
        format={formatUDim2}
        parse={parseUDim2}
        onChange={onChange}
      />
    )
  }
  if (name.endsWith('Color3')) {
    return (
      <ColorField label={name} value={value as Color3} onChange={onChange} />
    )
  }
  const transparency = name.endsWith('Transparency')
  return (
    <NumberField
      label={name}
      value={value as number}
      min={transparency ? 0 : -Infinity}
      max={transparency ? 1 : Infinity}
      onChange={onChange}
    />
  )
}
