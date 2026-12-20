import { useState } from 'react'
import type { Person } from '../../cloud/presence.ts'
import { useAuthStore } from '../../store/authStore.ts'
import { usePresence } from '../../store/presence.ts'

// Who else has this project open: a short row of pictures in the top bar,
// each ringed in that person's colour (store/presence.ts keeps the list).
// You aren't shown (your own picture is the account button beside it), and
// nothing is drawn while you're the only one here.
const MAX_SHOWN = 4

export function People() {
  const people = usePresence((state) => state.people)
  const myId = useAuthStore((state) => state.account?.id)
  const others = people.filter((person) => person.userId !== myId)
  if (others.length === 0) return null

  const shown = others.slice(0, MAX_SHOWN)
  const hidden = others.slice(MAX_SHOWN)
  return (
    <ul aria-label="Also here" className="flex items-center pr-1 pl-1">
      {shown.map((person) => (
        // -ml-1 tucks each picture slightly under the next one.
        <li key={person.userId} className="-ml-1 flex">
          <Face person={person} />
        </li>
      ))}
      {hidden.length > 0 && (
        <li className="-ml-1 flex">
          <span
            title={hidden.map((person) => person.name).join(', ')}
            className="flex size-6 items-center justify-center rounded-full bg-raised text-note text-muted ring-2 ring-panel"
          >
            <span aria-hidden>+{hidden.length}</span>
            <span className="sr-only">
              and {hidden.map((person) => person.name).join(', ')}
            </span>
          </span>
        </li>
      )}
    </ul>
  )
}

// One person: their picture inside a ring of their colour, or their first
// letter on their colour when there's no picture (or it fails to load).
// The outer ring in the bar's own colour keeps neighbouring faces apart.
export function Face({ person }: { person: Person }) {
  const [failed, setFailed] = useState(false)
  return (
    <span
      title={person.name}
      style={{ backgroundColor: person.color }}
      className="flex size-6 items-center justify-center rounded-full ring-2 ring-panel"
    >
      {person.avatarUrl && !failed ? (
        <img
          src={person.avatarUrl}
          alt={person.name}
          referrerPolicy="no-referrer"
          // 20px inside the 24px circle: the colour shows as a 2px ring.
          className="size-5 rounded-full bg-raised object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span
          role="img"
          aria-label={person.name}
          className="text-note font-semibold text-select-ink"
        >
          {person.name.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  )
}
