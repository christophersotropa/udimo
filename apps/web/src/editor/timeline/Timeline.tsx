import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createId } from '../../lib/ids.ts'
import { formatNumber } from '../../lib/numbers.ts'
import {
  animationLength,
  animationPose,
  findKeyframe,
  snapTime,
  withKeyframe,
  withoutKeyframe,
  withoutTrack,
  withTrack,
} from '../../model/animations.ts'
import { EASING_DIRECTION, EASING_STYLE, enumNames } from '../../model/enums.ts'
import {
  type LogicPropertyName,
  type LogicValue,
  propertiesFor,
  propertyFits,
  startingValue,
} from '../../model/logicProperties.ts'
import type {
  AnimationTrack,
  Keyframe,
  NodeId,
  UiAnimation,
} from '../../model/types.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { TIMELINE_HEIGHT, useViewStore } from '../../store/viewStore.ts'
import { ClassIcon } from '../panels/ClassIcon.tsx'
import { NumberField, SelectField, TextField } from '../panels/fields.tsx'
import { CloseIcon, PauseIcon, PlayIcon, PlusIcon } from '../panels/icons.tsx'
import { LogicValueField } from '../panels/LogicValueField.tsx'
import { StripLine } from '../panels/PanelResizer.tsx'
import { useStripDrag } from '../panels/useStripDrag.ts'
import { Button, IconButton } from '../ui/Button.tsx'
import { CheckBoxInput } from '../ui/Checkbox.tsx'

// The animation timeline: a panel under the Design canvas for making the
// keyframe animations in model/animations.ts. Pick or make an animation
// in its header; each track (one element's property) is a row, its
// keyframes diamonds along a time ruler. Click a row to add a keyframe
// there, drag one to move it in time, select one to change its value and
// easing on the right. The playhead marks a time (previewing the UI at
// that time comes in a later build). Every change is one undo step.

// How many pixels a second takes up on the ruler.
const PIXELS_PER_SECOND = 200
// Room before 0 s, so the first keyframe and the 0 aren't on the edge.
const LEAD = 12
// Where a time sits along a track row or the ruler, in pixels.
const xOf = (time: number) => LEAD + time * PIXELS_PER_SECOND
// The time at a pixel along a row or the ruler, snapped to the grid.
const timeAtX = (x: number) => snapTime((x - LEAD) / PIXELS_PER_SECOND)
// The track names' column.
const LABEL_WIDTH = 220

const store = useDocumentStore.getState
const view = useViewStore.getState
const seconds = (n: number) => `${formatNumber(Math.round(n * 100) / 100)} s`

export function Timeline() {
  const doc = useDocumentStore((state) => state.document)
  const animations = doc.animations
  const timeline = useViewStore((state) => state.timeline)
  const list = Object.values(animations ?? {})
  const animation =
    (timeline.animation && animations?.[timeline.animation]) || list[0] || null
  const length = animation ? animationLength(animation) : 0

  // Playing: the playhead moves on in real time. `round` counts a looping
  // animation's repeats (later rounds set off from where the last ended).
  const [playing, setPlaying] = useState(false)
  const [round, setRound] = useState(0)
  usePlayback(playing, length, animation?.loop ?? false, {
    onRound: () => setRound((n) => n + 1),
    onEnd: () => setPlaying(false),
  })
  function togglePlay() {
    if (playing) {
      setPlaying(false)
      return
    }
    // From the start again if it had played to the end.
    if (timeline.time >= length) view().setTimeline({ time: 0 })
    setRound(0)
    setPlaying(true)
  }

  // The canvas shows the animation at the playhead (see useShownNode)
  // while the timeline is open, and goes back to the design when it
  // closes.
  useEffect(() => {
    view().setAnimationPreview(
      animation
        ? {
            name: animation.name,
            time: timeline.time,
            pose: animationPose(doc, animation, timeline.time, round),
          }
        : null,
    )
  }, [doc, animation, timeline.time, round])
  useEffect(() => () => view().setAnimationPreview(null), [])

  // While paused, changes to animated properties (dragging on the canvas,
  // typing in Properties) set keyframes at the playhead: that's what the
  // canvas shows there (see keyframeCapture in the document store). Not
  // while playing, and not once the timeline closes.
  const animationId = animation?.id ?? null
  useEffect(() => {
    store().setKeyframeCapture(
      animationId && !playing
        ? { animation: animationId, time: timeline.time }
        : null,
    )
  }, [animationId, playing, timeline.time])
  useEffect(() => () => store().setKeyframeCapture(null), [])

  // Its own keys while you work in it: Space plays and pauses, Delete
  // removes the selected keyframe (not the selected element), Escape lets
  // go of it. (The editor's other shortcuts skip anything marked
  // data-own-keys.)
  function onKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    if (target.closest('input, select, textarea')) return
    if (event.key === ' ' && animation && length > 0) {
      event.preventDefault()
      togglePlay()
      return
    }
    const selected = timeline.keyframe
    if (!animation || !selected) return
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      save(withoutKeyframe(animation, selected.track, selected.key))
      view().setTimeline({ keyframe: null })
    } else if (event.key === 'Escape') {
      view().setTimeline({ keyframe: null })
    }
  }

  return (
    <section
      aria-label="Animation timeline"
      data-own-keys
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="relative flex min-h-0 flex-col border-t border-line bg-panel outline-none"
      style={{ height: timeline.height }}
    >
      <HeightResizer height={timeline.height} />
      <Header
        animation={animation}
        list={list}
        time={timeline.time}
        playing={playing}
        onTogglePlay={togglePlay}
      />
      {animation ? (
        <div className="flex min-h-0 flex-1">
          <Tracks animation={animation} />
          <Inspector animation={animation} />
        </div>
      ) : (
        <div className="grid flex-1 place-items-center px-6 text-center">
          <div className="max-w-sm">
            <p className="text-body text-ink">No animations yet</p>
            <p className="mt-1 text-body text-muted">
              Make one, then select an element and add a track for the property
              to animate. A Play animation node in the logic graph plays it.
            </p>
            <Button
              className="mt-3"
              icon={<PlusIcon />}
              onClick={() =>
                view().setTimeline({ animation: store().addAnimation() })
              }
            >
              New animation
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

// Saves a changed animation's tracks (one undo step).
function save(animation: UiAnimation) {
  store().updateAnimation(animation.id, { tracks: animation.tracks })
}

// Its top edge: drag to make the timeline taller or shorter, double-click
// to put it back, like the side panels' edges.
function HeightResizer({ height }: { height: number }) {
  const { dragging, handlers } = useStripDrag(
    (event) => ({ y: event.clientY, height }),
    (start, event) =>
      view().setTimeline({ height: start.height - (event.clientY - start.y) }),
  )
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize the timeline"
      aria-valuenow={height}
      aria-valuemin={TIMELINE_HEIGHT.min}
      aria-valuemax={TIMELINE_HEIGHT.max}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      {...handlers}
      onDoubleClick={() =>
        view().setTimeline({ height: TIMELINE_HEIGHT.default })
      }
      className="group absolute inset-x-0 -top-1 z-30 flex h-2 cursor-row-resize touch-none outline-none"
    >
      <StripLine dragging={dragging} vertical={false} />
    </div>
  )
}

// The header: which animation, its name and Loop, New and Delete, where
// the playhead is, and Close.
function Header({
  animation,
  list,
  time,
  playing,
  onTogglePlay,
}: {
  animation: UiAnimation | null
  list: UiAnimation[]
  time: number
  playing: boolean
  onTogglePlay: () => void
}) {
  const { updateAnimation, deleteAnimation, addAnimation } = store()
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line pr-1.5 pl-3">
      <h2 className="text-body font-semibold text-ink">Timeline</h2>
      {animation && (
        <IconButton
          label={playing ? 'Pause (Space)' : 'Play on the canvas (Space)'}
          active={playing}
          disabled={animationLength(animation) === 0}
          onClick={onTogglePlay}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </IconButton>
      )}
      {animation && (
        <>
          {/* Switching only makes sense with more than one. */}
          {list.length > 1 && (
            <select
              aria-label="Animation"
              value={animation.id}
              onChange={(event) =>
                view().setTimeline({ animation: event.target.value })
              }
              className="h-6 w-40 rounded-sm bg-app px-1.5 text-xs text-ink ring-1 ring-line outline-none hover:ring-hover focus:ring-accent"
            >
              {list.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          <div className="w-36">
            <TextField
              label="Animation name"
              value={animation.name}
              onChange={(name) => updateAnimation(animation.id, { name })}
            />
          </div>
          <label className="flex items-center gap-1.5 text-note text-muted">
            <CheckBoxInput
              size={14}
              checked={animation.loop}
              onChange={(loop) => updateAnimation(animation.id, { loop })}
            />
            Loop
          </label>
        </>
      )}
      {list.length > 0 && (
        <IconButton
          label="New animation"
          onClick={() => view().setTimeline({ animation: addAnimation() })}
        >
          <PlusIcon />
        </IconButton>
      )}
      <span className="flex-1" />
      {animation && (
        <>
          <span className="text-note text-muted tabular-nums">
            {seconds(time)} / {seconds(animationLength(animation))}
          </span>
          <Button
            variant="ghost"
            onClick={() => {
              deleteAnimation(animation.id)
              view().setTimeline({ animation: null })
            }}
          >
            Delete animation
          </Button>
        </>
      )}
      <IconButton
        label="Close the timeline"
        onClick={() => view().setTimeline({ open: false })}
      >
        <CloseIcon />
      </IconButton>
    </div>
  )
}

// The tracks: a ruler along the top (click or drag it to move the
// playhead), a row per track, and a row to add one. The track names stay
// in view while the times scroll sideways.
function Tracks({ animation }: { animation: UiAnimation }) {
  const time = useViewStore((state) => state.timeline.time)
  // Room for the animation and a couple of seconds more to add to it.
  const span = Math.max(3, Math.ceil(animationLength(animation)) + 2)
  const width = span * PIXELS_PER_SECOND
  return (
    <div className="relative min-w-0 flex-1 overflow-auto">
      <div
        className="relative min-h-full"
        style={{ width: LABEL_WIDTH + width + 24 }}
      >
        <div className="sticky top-0 z-20 flex h-6 border-b border-line bg-panel">
          <div
            className="sticky left-0 z-10 shrink-0 border-r border-line bg-panel"
            style={{ width: LABEL_WIDTH }}
          />
          <Ruler span={span} />
        </div>
        {animation.tracks.map((track) => (
          <TrackRow key={track.id} animation={animation} track={track} />
        ))}
        <AddTrackRow animation={animation} />
        {/* The playhead, under the sticky names column if scrolled past. */}
        <div
          aria-hidden
          className="pointer-events-none absolute top-0 bottom-0 z-[5] w-px bg-select"
          style={{ left: LABEL_WIDTH + xOf(time) }}
        />
      </div>
    </div>
  )
}

// Seconds marked along the top: a tick each tenth, a number each half.
function Ruler({ span }: { span: number }) {
  const marks = Array.from({ length: span * 2 + 1 }, (_, i) => i / 2)
  // Press and drag to move the playhead (snapped to the grid).
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const ruler = event.currentTarget
    ruler.setPointerCapture(event.pointerId)
    const place = (x: number) =>
      view().setTimeline({
        time: timeAtX(x - ruler.getBoundingClientRect().left),
      })
    place(event.clientX)
    ruler.onpointermove = (e) => place(e.clientX)
    ruler.onpointerup = () => {
      ruler.onpointermove = null
      ruler.onpointerup = null
    }
  }
  return (
    <div
      className="relative flex-1 cursor-ew-resize"
      onPointerDown={onPointerDown}
      style={{
        backgroundImage: `repeating-linear-gradient(to right, var(--color-line) 0 1px, transparent 1px ${PIXELS_PER_SECOND / 10}px)`,
        backgroundSize: '100% 6px',
        backgroundPosition: `${LEAD}px bottom`,
        backgroundRepeat: 'repeat-x',
      }}
    >
      {marks.map((s) => (
        <span
          key={s}
          className="absolute top-0.5 -translate-x-1/2 text-note text-muted tabular-nums select-none"
          style={{ left: xOf(s) }}
        >
          {s === 0 ? '0' : formatNumber(s)}
        </span>
      ))}
    </div>
  )
}

// One track: its name (click to select the element), its keyframes, and
// a remove button. Click the empty row to add a keyframe at that time.
function TrackRow({
  animation,
  track,
}: {
  animation: UiAnimation
  track: AnimationTrack
}) {
  const element = useDocumentStore(
    (state) => state.document.nodes[track.element],
  )
  const selected = useViewStore((state) => state.timeline.keyframe)
  const laneRef = useRef<HTMLDivElement>(null)
  const fits = element ? propertyFits(element.className, track.property) : false

  // The time under the pointer, snapped.
  const timeAt = (x: number) =>
    timeAtX(x - laneRef.current!.getBoundingClientRect().left)

  // A click on the row itself (not a keyframe): a new keyframe there,
  // starting from the value just before it (the keyframe before, or the
  // element's own value), so you only change what should change.
  function onLanePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || !element) return
    const time = timeAt(event.clientX)
    const before = [...track.keyframes].reverse().find((k) => k.time <= time)
    const keyframe: Keyframe = {
      id: createId(),
      time,
      value: structuredClone(
        before?.value ?? startingValue(track.property, element),
      ),
      easingStyle: before?.easingStyle ?? 'Quad',
      easingDirection: before?.easingDirection ?? 'Out',
    }
    save(withKeyframe(animation, track.id, keyframe))
    view().setTimeline({
      time,
      keyframe: { track: track.id, key: keyframe.id },
    })
  }

  // Press a keyframe to select it; drag it sideways to move it in time.
  // The whole drag is one undo step. It won't land on another keyframe.
  function onKeyPointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    keyframe: Keyframe,
  ) {
    event.stopPropagation()
    view().setTimeline({
      time: keyframe.time,
      keyframe: { track: track.id, key: keyframe.id },
    })
    const button = event.currentTarget
    button.setPointerCapture(event.pointerId)
    let grouped = false
    button.onpointermove = (e) => {
      const time = timeAt(e.clientX)
      const current = store().document.animations?.[animation.id]
      const now = current && findKeyframe(current, track.id, keyframe.id)
      if (!current || !now || now.keyframe.time === time) return
      if (
        now.track.keyframes.some((k) => k.id !== keyframe.id && k.time === time)
      ) {
        return
      }
      if (!grouped) {
        store().beginGroup()
        grouped = true
      }
      save(withKeyframe(current, track.id, { ...now.keyframe, time }))
      view().setTimeline({ time })
    }
    button.onpointerup = () => {
      button.onpointermove = null
      button.onpointerup = null
      if (grouped) store().endGroup()
    }
  }

  return (
    <div className="flex h-8 border-b border-line/60">
      <div
        className="sticky left-0 z-10 flex shrink-0 items-center gap-1.5 border-r border-line bg-panel pr-1 pl-2.5"
        style={{ width: LABEL_WIDTH }}
      >
        {element && <ClassIcon className={element.className} />}
        <button
          type="button"
          title="Select this element"
          onClick={() => element && store().select(element.id)}
          className={`min-w-0 flex-1 truncate text-left text-body ${fits ? 'text-ink' : 'text-warn'}`}
        >
          {element ? element.name : 'Deleted element'}
          <span className="text-muted"> · {track.property}</span>
        </button>
        <IconButton
          label={`Remove the ${track.property} track`}
          onClick={() => save(withoutTrack(animation, track.id))}
        >
          <CloseIcon size={12} />
        </IconButton>
      </div>
      <div
        ref={laneRef}
        className="relative flex-1 cursor-copy"
        onPointerDown={onLanePointerDown}
        title="Click to add a keyframe"
      >
        {track.keyframes.map((keyframe) => {
          const isSelected =
            selected?.track === track.id && selected.key === keyframe.id
          return (
            <button
              key={keyframe.id}
              type="button"
              aria-label={`Keyframe at ${seconds(keyframe.time)}`}
              aria-pressed={isSelected}
              onPointerDown={(event) => onKeyPointerDown(event, keyframe)}
              className={`absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-ew-resize rounded-[1px] ring-1 ${
                isSelected
                  ? 'bg-select ring-select'
                  : 'bg-action ring-raised hover:bg-ink'
              }`}
              style={{ left: xOf(keyframe.time) }}
            />
          )
        })}
      </div>
    </div>
  )
}

// The row under the tracks: add a track for the selected element (one
// element selected), picking which of its properties to animate.
function AddTrackRow({ animation }: { animation: UiAnimation }) {
  const target = useDocumentStore((state) => {
    const [id] = state.selection
    const node = state.selection.length === 1 ? state.document.nodes[id] : null
    return node && node.parentId !== null ? node : null
  })
  const taken = new Set(
    animation.tracks
      .filter((t) => t.element === target?.id)
      .map((t) => t.property),
  )
  const options = target
    ? propertiesFor(target.className, 'tween').filter((p) => !taken.has(p))
    : []
  return (
    <div className="flex h-8">
      <div
        className="sticky left-0 z-10 flex shrink-0 items-center border-r border-line bg-panel px-2.5"
        style={{ width: LABEL_WIDTH }}
      >
        {target && options.length > 0 ? (
          <select
            aria-label={`Add a track for ${target.name}`}
            value=""
            onChange={(event) =>
              addTrack(
                animation,
                target.id,
                event.target.value as LogicPropertyName,
              )
            }
            className="h-6 w-full rounded-sm bg-app px-1.5 text-xs text-muted ring-1 ring-line outline-none hover:ring-hover focus:ring-accent"
          >
            <option value="" disabled>
              + Add a track for {target.name}…
            </option>
            {options.map((property) => (
              <option key={property} value={property}>
                {property}
              </option>
            ))}
          </select>
        ) : (
          <span className="truncate text-note text-muted">
            {target
              ? `Every property of ${target.name} has a track`
              : 'Select an element to animate it'}
          </span>
        )}
      </div>
    </div>
  )
}

function addTrack(
  animation: UiAnimation,
  element: NodeId,
  property: LogicPropertyName,
) {
  save(withTrack(animation, { id: createId(), element, property }))
}

// The selected keyframe's time, value and easing, beside the tracks.
function Inspector({ animation }: { animation: UiAnimation }) {
  const selected = useViewStore((state) => state.timeline.keyframe)
  const element = useDocumentStore((state) => {
    const track = selected
      ? animation.tracks.find((t) => t.id === selected.track)
      : undefined
    return track ? state.document.nodes[track.element] : undefined
  })
  const found =
    selected && findKeyframe(animation, selected.track, selected.key)
  if (!found) return null
  const { track, keyframe } = found
  const change = (changes: Partial<Keyframe>) =>
    save(withKeyframe(animation, track.id, { ...keyframe, ...changes }))

  return (
    <aside
      aria-label="Keyframe"
      className="w-64 shrink-0 space-y-2 overflow-y-auto border-l border-line p-3"
    >
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 truncate text-body font-semibold text-ink">
          Keyframe
          <span className="font-normal text-muted">
            {' '}
            · {element?.name ?? 'Deleted element'} · {track.property}
          </span>
        </p>
        <IconButton
          label="Delete this keyframe (Delete)"
          onClick={() => {
            save(withoutKeyframe(animation, track.id, keyframe.id))
            view().setTimeline({ keyframe: null })
          }}
        >
          <CloseIcon size={12} />
        </IconButton>
      </div>
      <InspectorRow label="Time">
        <NumberField
          label="Keyframe time"
          min={0}
          value={keyframe.time}
          onChange={(time) => {
            change({ time })
            view().setTimeline({ time })
          }}
        />
        <span className="text-note text-muted">s</span>
      </InspectorRow>
      <InspectorRow label="Value">
        <LogicValueField
          name={track.property}
          value={keyframe.value}
          onChange={(value: LogicValue) => change({ value })}
        />
      </InspectorRow>
      <InspectorRow label="Easing">
        <SelectField
          label="Easing style"
          value={keyframe.easingStyle}
          options={enumNames(EASING_STYLE)}
          onChange={(easingStyle) => change({ easingStyle })}
        />
        <SelectField
          label="Easing direction"
          value={keyframe.easingDirection}
          options={enumNames(EASING_DIRECTION)}
          onChange={(easingDirection) => change({ easingDirection })}
        />
      </InspectorRow>
      <p className="text-note text-pretty text-muted">
        Easing is how the track gets here from the keyframe before (or, for the
        first, from the {track.property} it has when the animation starts).
      </p>
    </aside>
  )
}

function InspectorRow({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-2">
      <span className="text-note text-muted">{label}</span>
      <div className="flex min-w-0 items-center gap-1">{children}</div>
    </div>
  )
}

// While `playing`, moves the playhead on in real time, one screen frame at
// a time (requestAnimationFrame), from wherever it is. At the end it stops
// (onEnd), or with `loop` starts the next round (onRound).
function usePlayback(
  playing: boolean,
  length: number,
  loop: boolean,
  { onRound, onEnd }: { onRound: () => void; onEnd: () => void },
) {
  // The latest callbacks and settings, read by the running loop, so it
  // needn't restart when they change.
  const latest = useRef({ length, loop, onRound, onEnd })
  useEffect(() => {
    latest.current = { length, loop, onRound, onEnd }
  })
  useEffect(() => {
    if (!playing) return
    let start = performance.now() - view().timeline.time * 1000
    let frame = 0
    const tick = (now: number) => {
      const { length, loop, onRound, onEnd } = latest.current
      let time = (now - start) / 1000
      if (time >= length) {
        if (!loop || length <= 0) {
          view().setTimeline({ time: length })
          onEnd()
          return
        }
        start += length * 1000
        time -= length
        onRound()
      }
      view().setTimeline({ time })
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])
}
