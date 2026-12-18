import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ColumnMemory, columnSignature } from "../../lib/columnWidths"
import { defaultView, reconcileView, type GridView } from "../../lib/gridView"
import type { ColumnInfo } from "../../lib/mysql"

interface StoredView {
  view: GridView
  /** The rows the sort was chosen for; another result starts unsorted. */
  resultKey: string | undefined
}

const memory = new ColumnMemory<StoredView>()

/** Drops the remembered column layouts of every grid of a closed tab. */
export function forgetTabGridViews(tabId: string): void {
  memory.forgetPrefix(`${tabId}:`)
}

function recall(names: readonly string[], memoryKey?: string, resultKey?: string): GridView {
  const stored = memoryKey ? memory.recall(memoryKey, names) : undefined
  if (!stored) return defaultView(names.length)
  const sameRows = resultKey !== undefined && stored.resultKey === resultKey
  return sameRows ? stored.view : { ...stored.view, sort: null }
}

/**
 * Column order, hidden columns and sort of one grid. With a `memoryKey`, a grid that remounts
 * with the same column names keeps the order and hidden columns the user chose, and the sort
 * too while `resultKey` (the loaded rows) stays the same. Columns that change without a
 * remount carry the view over by name.
 */
export function useGridView(
  columns: readonly ColumnInfo[],
  memoryKey?: string,
  resultKey?: string,
) {
  const names = useMemo(() => columns.map((column) => column.name), [columns])
  const [state, setState] = useState(() => ({
    names,
    view: recall(names, memoryKey, resultKey),
  }))
  let current = state
  if (state.names !== names && columnSignature(state.names) !== columnSignature(names)) {
    current = { names, view: reconcileView(state.view, state.names, names) }
    setState(current)
  }
  const changed = useRef(false)

  useEffect(() => {
    if (memoryKey && changed.current) {
      memory.remember(memoryKey, current.names, { view: current.view, resultKey })
    }
  }, [memoryKey, resultKey, current.names, current.view])

  const update = useCallback((change: (view: GridView) => GridView) => {
    changed.current = true
    setState((previous) => {
      const view = change(previous.view)
      return view === previous.view ? previous : { ...previous, view }
    })
  }, [])

  return { view: current.view, update }
}
