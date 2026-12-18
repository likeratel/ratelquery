import { ExportMenu } from "../../components/ui"
import type { DynamoExportRequest } from "../../lib/dynamo"
import { itemExportScopes, type ExportView, type ItemExportLayout } from "../../lib/exportScopes"
import { DYNAMO_EXPORT_FORMATS, exportDynamo } from "./exportDynamo"

/** What the item grid shows, so the export writes the same attributes in the same order. */
export interface ItemsExportView extends ExportView {
  /** Shown attributes first, hidden ones left out; undefined when the columns are as they came. */
  layout: ItemExportLayout | undefined
}

interface DynamoExportMenuProps {
  connectionId: string
  table: string | null
  request: DynamoExportRequest | null
  /** The item grid's columns and sort; null while the grid isn't shown. */
  view: ItemsExportView | null
}

/** Exports every item matching the request behind the current results. */
export function DynamoExportMenu({ connectionId, table, request, view }: DynamoExportMenuProps) {
  return (
    <ExportMenu
      formats={DYNAMO_EXPORT_FORMATS}
      defaultFormat="json"
      scopesLabel="Items"
      scopes={request ? itemExportScopes(request, view ?? undefined) : []}
      disabled={!request || !table}
      disabledTitle="Run a scan or query first"
      onExport={(format) => {
        if (request && table) {
          void exportDynamo({ connectionId, table, request, format, layout: view?.layout })
        }
      }}
    />
  )
}
