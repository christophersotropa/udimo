import { createContext } from 'react'
import type { GraphNodeId } from '../../model/graph.ts'

// How a graph node asks LogicEditor to open the element picker: with its
// id and the element row's box on the page (the picker opens below it).
// A context (a value shared with every component inside it) rather than
// a prop, since React Flow, not LogicEditor, renders the nodes.
export const PickElementContext = createContext<
  (id: GraphNodeId, anchor: DOMRect) => void
>(() => {})
