//! Column choice of an export: the columns the grid shows, in its order.

use std::collections::HashSet;

use super::model::ExportColumn;
use crate::error::{AppError, AppResult};

/// Checks the shape of a column list before anything runs: at least one column, none twice.
pub fn check_column_list(wanted: Option<&[ExportColumn]>) -> AppResult<()> {
    let Some(wanted) = wanted else { return Ok(()) };
    if wanted.is_empty() {
        return Err(AppError::InvalidInput("Choose at least one column to export".into()));
    }
    let mut seen = HashSet::new();
    for column in wanted {
        if !seen.insert(column.index) {
            return Err(AppError::InvalidInput(format!(
                "Column `{}` is listed more than once",
                column.name
            )));
        }
    }
    Ok(())
}

/// Positions of the wanted columns in `names`, in the wanted order; `None` writes every column.
/// Each entry must name the column at its position, so a result whose columns changed since the
/// grid showed it is refused rather than exported under the wrong names.
pub fn select_columns(
    names: &[String],
    wanted: Option<&[ExportColumn]>,
) -> AppResult<Option<Vec<usize>>> {
    check_column_list(wanted)?;
    let Some(wanted) = wanted else { return Ok(None) };
    wanted
        .iter()
        .map(|column| match names.get(column.index) {
            Some(name) if *name == column.name => Ok(column.index),
            _ => Err(AppError::InvalidInput(format!(
                "The result has no column `{}` at position {}; run the query again",
                column.name,
                column.index + 1
            ))),
        })
        .collect::<AppResult<Vec<_>>>()
        .map(Some)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    fn col(index: usize, name: &str) -> ExportColumn {
        ExportColumn { index, name: name.into() }
    }

    #[test]
    fn without_a_list_every_column_goes_out() {
        assert_eq!(select_columns(&names(&["a", "b"]), None).unwrap(), None);
    }

    #[test]
    fn picks_columns_in_the_wanted_order_and_tells_repeated_names_apart() {
        let result = names(&["id", "name", "id"]);
        let wanted = [col(2, "id"), col(1, "name")];
        assert_eq!(select_columns(&result, Some(&wanted)).unwrap(), Some(vec![2, 1]));
    }

    #[test]
    fn refuses_empty_repeated_unknown_and_moved_columns() {
        let result = names(&["id", "name"]);
        let kind = |wanted: &[ExportColumn]| select_columns(&result, Some(wanted)).unwrap_err();
        let empty = kind(&[]);
        assert_eq!(empty.kind(), "invalid_input");
        assert!(empty.to_string().contains("at least one"), "{empty}");
        let twice = kind(&[col(0, "id"), col(0, "id")]);
        assert!(twice.to_string().contains("more than once"), "{twice}");
        let unknown = kind(&[col(5, "id")]);
        assert_eq!(unknown.kind(), "invalid_input");
        let moved = kind(&[col(0, "name")]);
        assert!(moved.to_string().contains("`name` at position 1"), "{moved}");
    }
}
