import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react"
import { autoFieldHeight } from "../../lib/dynamoTreeView"

interface TreeValueFieldProps {
  label: string
  value: string
  invalid: boolean
  onChange: (value: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  onBlur: () => void
}

/** The nearest ancestor that scrolls vertically, whose position a re-measure must keep. */
function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) {
      return node
    }
  }
  return null
}

/** Sets the field to the height that shows all of its text; returns that height. */
function fitToText(field: HTMLTextAreaElement): number {
  // Shrinking to measure can clip the panel's scroll position; put it back afterwards.
  const scroller = scrollParent(field)
  const top = scroller?.scrollTop ?? 0
  field.style.height = "auto"
  const border = field.offsetHeight - field.clientHeight
  const height = autoFieldHeight(field.scrollHeight + border, window.innerHeight)
  field.style.height = `${height}px`
  if (scroller) scroller.scrollTop = top
  return height
}

/**
 * A tree value's open field: grows to show the whole value (up to most of the window) and can be
 * resized by its corner, after which it keeps the height it was given.
 */
export function TreeValueField({ label, value, invalid, ...handlers }: TreeValueFieldProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  // The height last set to fit the text; a different height means the corner was dragged.
  const fitted = useRef<number | null>(null)
  const resized = useRef(false)

  useLayoutEffect(() => {
    const field = ref.current
    if (field && !resized.current) fitted.current = fitToText(field)
  }, [value])

  // Heights set by fitToText match `fitted`; any other height came from the corner. A new width
  // (panel or window resized) wraps the text differently, so the field is fitted again.
  useEffect(() => {
    const field = ref.current
    if (!field) return
    let width = field.offsetWidth
    let frame = 0
    const observer = new ResizeObserver(() => {
      // A hidden field reports no size; that is no resize.
      if (resized.current || fitted.current === null || field.offsetWidth === 0) return
      if (field.offsetHeight !== fitted.current) {
        resized.current = true
      } else if (field.offsetWidth !== width) {
        width = field.offsetWidth
        // Refitted on the next frame, so the observer isn't resized inside its own callback.
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => {
          if (!resized.current) fitted.current = fitToText(field)
        })
      }
    })
    observer.observe(field)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [])

  return (
    <textarea
      ref={ref}
      className="dyn-tree__input mono"
      aria-label={`Edit ${label}`}
      aria-invalid={invalid}
      title="Enter saves · Shift+Enter adds a line · Esc cancels · drag the corner to resize"
      rows={1}
      value={value}
      autoFocus
      spellCheck={false}
      onChange={(event) => handlers.onChange(event.target.value)}
      onKeyDown={handlers.onKeyDown}
      onBlur={handlers.onBlur}
    />
  )
}
