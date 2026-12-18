import { ExportMenu } from "../../components/ui"
import {
  exportViewOf,
  loadedRowOrder,
  resultExportColumns,
  rowExportScopes,
} from "../../lib/exportScopes"
import type { DisplayRow } from "../../lib/gridEdits"
import type { GridLayout } from "../../lib/gridView"
import type { RowsResult } from "../../lib/mysql"
import { EXPORT_FORMATS, exportResult } from "./exportResult"

interface ResultExportMenuProps {
  connectionId: string
  result: RowsResult
  /** Full export re-runs the statement, so it is only offered for single-statement runs. */
  allowFull: boolean
  database: string | null
  /** The grid's rows (with pending edits) and what it shows, so exports follow the screen. */
  rows: readonly DisplayRow[]
  layout: GridLayout | null
}

export function ResultExportMenu({
  connectionId,
  result,
  allowFull,
  database,
  rows,
  layout,
}: ResultExportMenuProps) {
  return (
    <ExportMenu
      formats={EXPORT_FORMATS}
      defaultFormat="csv"
      scopesLabel="Rows"
      scopes={rowExportScopes(result.rowCount, allowFull, exportViewOf(layout))}
      onExport={(format, scope) =>
        void exportResult({
          connectionId,
          result,
          format,
          scope,
          database,
          columns: resultExportColumns(result.columns, layout),
          rowOrder: loadedRowOrder(rows, layout),
        })
      }
    />
  )
}
