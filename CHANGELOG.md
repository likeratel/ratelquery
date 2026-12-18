# Changelog

Notable changes to ratelquery, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/). The section for a version becomes the body of its
GitHub Release (see [Releases](CONTRIBUTING.md#releases)).

## [Unreleased]

## [0.7.0] - 2026-12-18

### Added

- **Select several DynamoDB items and copy them.** Tick the checkboxes, click a row and
  Shift-click another to select the rows between, `⌘`-click to add or remove one, `⌘A` to
  select all and Esc to clear. The toolbar shows how many items are selected, and the new Copy
  menu beside Export, a right-click on a row, `⌘C` and `⌘⇧C` copy the selection as shown.
  "Copy items as JSON" copies whole items, one as an object and several as an array, with numbers
  kept at full precision.

### Changed

- **Long values in the DynamoDB item tree open in a multi-line field** sized to show the whole
  value, up to 70% of the window. Drag its corner to resize it. Enter saves, Shift+Enter adds a
  line and Esc cancels; editing a value with line breaks no longer loses them.

## [0.6.0] - 2026-12-18

### Added

- **Sort, hide and reorder result columns** in every results grid (MySQL, Athena, DynamoDB and
  the trash). Click a header to sort the loaded rows ascending, then descending, then back to
  the original order; empty values stay at the bottom and rows you are adding stay last. Drag a
  header to move the column (Esc cancels). The button at the grid's top left, a right-click on a
  header or `⇧F10` opens a list to show or hide columns, with Show all and Reset. Order and hidden
  columns stay while the tab shows the same columns; a new run clears the sort.
- **Copy and export follow the grid as shown.** Copied cells and rows, and "Visible rows" exports,
  use the shown columns in their order and the sorted row order. "Full result" and DynamoDB "All
  matching items" exports keep the shown columns and their order but not the sort, since they
  read the data again; the export menu says so. DynamoDB keeps attributes that only appear on
  other pages, after the shown ones.
- **DynamoDB filter builder.** Filter on non-key attributes with rows of attribute, operator
  (`=`, `≠`, `<`, `≤`, `>`, `≥`, begins with, contains, between, exists, not exists), type and
  value, joined with AND. The previous expression, names and values fields are under Advanced,
  filled in from the builder when you switch.
- **DynamoDB request preview.** A line under the form shows the request Run sends, such as
  `pk = "u1" AND begins_with(sk, "2025") · filter: status = "open" · limit 100`, or why it can't
  be sent yet.

### Changed

- **The DynamoDB key condition reads as one line**: `pk = [value] AND sk [operator] [value]`. The
  sort key field is always shown and greys out with "no condition"; ascending or descending is a
  toggle beside it. Scan says it reads every item instead of hiding the key fields.
- When a filter leaves a DynamoDB page short and there is a next page, the result bar says how
  many of the items read matched and that more may be on the next page, since DynamoDB applies
  the limit before the filter.
- A partition or sort key used as a filter condition in a Query is refused with a pointer to the
  Key row, before DynamoDB rejects it. Key values with leading or trailing spaces are flagged.

## [0.5.1] - 2026-11-24

### Changed

- **The macOS app bundle is now `RatelQuery.app`**, so Spotlight finds it when you type `query`:
  Spotlight matches the start of a word, and the capital letter gives it one. The macOS disk images
  are named `RatelQuery_<version>_<arch>.dmg` and the app menu reads RatelQuery. Windows and Linux
  installers keep their names, and connections and settings are untouched because the app
  identifier is the same. When you drag the new app into Applications, replace the old one.

## [0.5.0] - 2026-11-23

### Added

- **Hover for schema details.** Rest the pointer on a name in the SQL editor to see what it is: a
  column's type, `NULL` / `NOT NULL`, primary key, auto increment, default and comment; a table's
  or view's columns; a database's table count. Qualified names (`db.table.column`, `alias.column`)
  and aliases resolve like completion, and a column found in more than one joined table shows each.
- **ENUM and SET values in completion.** After `status =`, `!=`, `<>`, `<=>` or inside
  `status IN (...)`, completion offers the column's members as string literals, in declared order.
  Inside a quote (`status = '|'`) it offers the bare members and closes the quote for you.
- **Whole-window zoom.** `⌘=` / `⌘-` / `⌘0` zoom the entire window from 80% to 175%, also in
  Settings → Appearance (#5).
- **Reveal the active tab in the Connections tree** with `⌘⇧E`: the sidebar expands down to the
  tab's database or table and focuses it. Settings → Sidebar can do this on every tab switch (#7).

### Changed

- The sidebar toggle sits at the top left, beside the window controls (#5).

### Fixed

- `USE db` in a query tab now moves the tab's Database picker, and rows read after a `USE` are
  edited in that database (#6).

### Security

- Updated `url` to 2.5.9 for RUSTSEC-2026-0592.

## [0.4.0] - 2026-11-17

### Added

- **Trash for deleted MySQL rows.** Rows deleted from the grid, or by a single-table `DELETE` run
  from the editor, are saved to a Trash on this computer before they are deleted, and can be
  restored (to the original or another connection) or deleted for good. Entries are removed after
  30 days by default.
- The app asks before a delete that can't be backed up: multi-table `DELETE`, functions with side
  effects, transaction statements in the script, MyISAM tables, more than 10,000 rows.
- Applying grid edits that update or delete rows shows the exact statements first.
- Delete row works on every checked row and is always available on editable results.
- `⇧⌘W` closes every tab of the current connection.

### Security

- Updated `russh` for RUSTSEC-2026-0495.

## [0.3.0] - 2026-11-03

### Added

- DynamoDB items open in a Tree and a JSON view with find, and nested values (including JSON
  stored in a string) can be edited in place, guarded by the values you loaded (#2).

### Fixed

- Connection layouts nested deeper than `serde_json`'s default limit load again (#4).
- The `Esc` that ends an IME composition no longer closes the DynamoDB item editor.

### Security

- Updated crates with RustSec advisories (#3).

## [0.2.1] - 2026-11-03

### Added

- Folders inside folders in the connection sidebar (#1).

### Fixed

- Athena results show in both Results and Output.

## [0.2.0] - 2026-10-20

### Added

- Amazon Athena connections: catalog in the sidebar, completion from the Glue Data Catalog, bytes
  scanned and engine time per statement.
- Tabs grouped by connection, with a strip naming the server and database each query runs in.
- Chrome-style shortcuts: `⌘1`–`⌘8` switch tabs, `⌘9` jumps to the last one, and with `⌥` they
  switch connections.
- Results and an Output log of every statement, kept for 30 days by default.
- Connection folders, manual ordering, and duplicating a connection with its saved secrets.
- DynamoDB grid editing for string, number and boolean cells, applied together.
- Resizable sidebar and DynamoDB panels.
- Row selection and copy options in the result grid.
- The query tabs open at quit are restored on launch.

### Fixed

- MySQL results no longer show as read only in reopened tabs, with `ORDER BY a, b DESC`, with
  names in a different letter case or with `db.table` names.

[Unreleased]: https://github.com/likeratel/ratelquery/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/likeratel/ratelquery/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/likeratel/ratelquery/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/likeratel/ratelquery/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/likeratel/ratelquery/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/likeratel/ratelquery/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/likeratel/ratelquery/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/likeratel/ratelquery/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/likeratel/ratelquery/releases/tag/v0.2.0
