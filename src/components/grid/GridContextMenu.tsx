import type { RefObject } from "react"
import { createPortal } from "react-dom"
import type { Point } from "../../lib/menuPosition"
import { Menu, type MenuItem } from "../ui/Menu"

/** Class on the context menu, so the grid can tell whether focus is still inside it. */
export const GRID_CONTEXT_MENU_CLASS = "grid-context-menu"

interface GridContextMenuProps {
  position: Point
  items: readonly MenuItem[]
  onClose: () => void
  /** Accessible name of the menu; defaults to the row menu's. */
  label?: string
  /** Extra class names, such as the column list's. */
  className?: string
  /** The button that opened the menu, so pressing it again closes rather than reopens it. */
  triggerRef?: RefObject<HTMLElement | null>
  /** Whether scrolling the grid or page closes the menu (default true). */
  closeOnScroll?: boolean
}

/**
 * Menu at the pointer for a right-clicked row or header, or below the column button. Rendered
 * into the body, so the grid's scroll area and the translated row slots can't clip or offset it.
 */
export function GridContextMenu({
  position,
  items,
  onClose,
  label = "Row actions",
  className,
  triggerRef,
  closeOnScroll,
}: GridContextMenuProps) {
  return createPortal(
    <Menu
      label={label}
      className={["grid-menu", GRID_CONTEXT_MENU_CLASS, className].filter(Boolean).join(" ")}
      position={position}
      items={items}
      onClose={onClose}
      triggerRef={triggerRef}
      closeOnScroll={closeOnScroll}
    />,
    document.body,
  )
}
