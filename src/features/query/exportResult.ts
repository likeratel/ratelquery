import { save } from "@tauri-apps/plugin-dialog"
import { originTable } from "../../lib/gridEdits"
import { formatBytes } from "../../lib/cellFormat"
import type { ConnectionId } from "../../lib/connections"
import { isAppError } from "../../lib/ipc"
import {
  mysqlApi,
  type ExportColumn,
  type ExportFormat,
  type ExportOptions,
  type RowsResult,
} from "../../lib/mysql"
import { showToast } from "../../components/ui"

export type ExportScope = "visible" | "full"

export const EXPORT_FORMATS: readonly { format: ExportFormat; label: string }[] = [
  { format: "csv", label: "CSV" },
  { format: "json", label: "JSON" },
  { format: "sql", label: "SQL inserts" },
]

const DEFAULT_TABLE = "export"

/** Table name for INSERT statements: the single origin table when there is one. */
export function exportTableName(result: RowsResult): string {
  return originTable(result.columns, result.statement, null) ?? DEFAULT_TABLE
}

interface ExportRequest {
  connectionId: ConnectionId
  result: RowsResult
  format: ExportFormat
  scope: ExportScope
  /** Database the statement ran against; a full export re-runs it there. */
  database: string | null
  /** Columns on screen, left to right; every column when absent. Both scopes follow it. */
  columns?: ExportColumn[]
  /**
   * Indexes of the loaded rows in screen order when the grid is sorted. Only the visible rows
   * follow it; a full export re-runs the statement and keeps its own order.
   */
  rowOrder?: readonly number[]
}

/** Asks for a path, writes the file through the backend and reports the outcome as a toast. */
export async function exportResult({
  connectionId,
  result,
  format,
  scope,
  database,
  columns,
  rowOrder,
}: ExportRequest) {
  const tableName = exportTableName(result)
  let path: string | null
  try {
    path = await save({
      title: "Export result",
      defaultPath: `${tableName}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    })
  } catch {
    showToast({ tone: "error", message: "The save dialog isn't available here" })
    return
  }
  if (!path) return
  const options: ExportOptions = {
    format,
    path,
    tableName,
    includeHeader: true,
    ...(database ? { database } : {}),
    ...(columns ? { columns } : {}),
  }
  const shownRows = rowOrder ? rowOrder.map((index) => result.rows[index]) : result.rows
  try {
    const written =
      scope === "full"
        ? await mysqlApi.export(connectionId, result.statement, options)
        : await mysqlApi.exportRows(result.columns, shownRows, options)
    const rows = written.rows === 1 ? "row" : "rows"
    showToast({
      tone: "success",
      message: `Exported ${written.rows.toLocaleString()} ${rows} · ${formatBytes(written.bytes)}`,
    })
  } catch (raw) {
    showToast({
      tone: "error",
      message: "Export failed",
      detail: isAppError(raw) ? raw.message : undefined,
    })
  }
}
