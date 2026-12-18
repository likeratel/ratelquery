import { formatElapsed } from "../../lib/cellFormat"
import type { Page } from "../../lib/dynamo"
import { filteredPageNote } from "../../lib/dynamoFilter"
import { useCountUp } from "../query/useCountUp"

/**
 * Item count (counting up once per run), scanned count and elapsed time for a page. A page the
 * filter thinned out with more left to read says so, since it can look like the end.
 */
export function PageMeta({ page, runKey }: { page: Page; runKey: string }) {
  const shown = useCountUp(page.count, runKey)
  const note = filteredPageNote(page)
  return (
    <div className="result-meta">
      <span className="result-meta__count">
        <span className="result-meta__number">{shown.toLocaleString()}</span>{" "}
        {page.count === 1 ? "item" : "items"}
      </span>
      {note ? (
        <span className="dyn-page-note" title="The filter runs after Limit items are read">
          {note}
        </span>
      ) : (
        page.scannedCount !== page.count && (
          <span className="result-meta__muted" title="Items read before the filter was applied">
            {page.scannedCount.toLocaleString()} scanned
          </span>
        )
      )}
      <span className="result-meta__muted">{formatElapsed(page.elapsedMs)}</span>
    </div>
  )
}
