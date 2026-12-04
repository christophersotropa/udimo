import { type ValueType } from '../../model/graph.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { SelectField, TextField } from '../panels/fields.tsx'
import { CloseIcon, PlusIcon } from '../panels/icons.tsx'
import { Button, IconButton } from '../ui/Button.tsx'
import { Popover } from '../ui/Popover.tsx'
import { ConstantField } from './NodeSettingsFields.tsx'

// The graph's variables (LogicVariable in model/graph.ts): a button beside
// "Add node" that opens a list of them, where you make, rename, retype and
// delete them and set what each starts at. Get variable and Set variable
// nodes then pick one from their dropdown.

const TYPE_LABELS: Record<ValueType, string> = {
  number: 'Number',
  boolean: 'True/false',
}

export function VariablesMenu() {
  const variables = useDocumentStore((state) => state.document.logic?.variables)
  const list = Object.values(variables ?? {})
  const store = useDocumentStore.getState

  return (
    <Popover
      width="w-96"
      trigger={({ open, toggle }) => (
        <Button aria-expanded={open} onClick={toggle}>
          Variables{list.length > 0 ? ` (${list.length})` : ''}
        </Button>
      )}
    >
      {() => (
        <div className="px-2 pt-1 pb-1.5">
          <p className="px-1 pb-2 text-note text-pretty text-muted">
            Every handler shares these, and they keep their values between
            presses. Each starts at the value here when the game starts.
          </p>
          {list.length > 0 && (
            <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_5rem_auto] items-center gap-1.5 pb-1.5">
              <span className="px-1 text-note text-muted">Name</span>
              <span className="text-note text-muted">Type</span>
              <span className="text-note text-muted">Starts at</span>
              <span />
              {list.map((variable) => (
                <VariableRow key={variable.id} id={variable.id} />
              ))}
            </div>
          )}
          <Button
            variant="ghost"
            icon={<PlusIcon />}
            onClick={() => store().addVariable()}
          >
            New variable
          </Button>
        </div>
      )}
    </Popover>
  )
}

// One variable's boxes, as four cells of the list's grid.
function VariableRow({ id }: { id: string }) {
  const variable = useDocumentStore(
    (state) => state.document.logic?.variables?.[id],
  )
  if (!variable) return null
  const { updateVariable, deleteVariable } = useDocumentStore.getState()
  return (
    <>
      <TextField
        label="Variable name"
        value={variable.name}
        onChange={(name) => updateVariable(id, { name })}
      />
      <SelectField<ValueType>
        label={`${variable.name} type`}
        value={variable.type}
        options={['number', 'boolean']}
        labels={TYPE_LABELS}
        onChange={(type) => updateVariable(id, { type })}
      />
      <ConstantField
        type={variable.type}
        value={variable.initial}
        onChange={(initial) => updateVariable(id, { initial })}
      />
      <IconButton
        label={`Delete ${variable.name}`}
        onClick={() => deleteVariable(id)}
      >
        <CloseIcon />
      </IconButton>
    </>
  )
}
