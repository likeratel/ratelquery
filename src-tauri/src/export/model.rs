use serde::{Deserialize, Serialize};

pub const DEFAULT_TABLE_NAME: &str = "export";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportFormat {
    Csv,
    Json,
    Sql,
}

/// One result column to export: its position in the result and the name expected there. Names
/// can repeat (a join's `id` columns), so the position picks the column and the name guards it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportColumn {
    pub index: usize,
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub format: ExportFormat,
    pub path: String,
    #[serde(default)]
    pub table_name: Option<String>,
    #[serde(default)]
    pub include_header: Option<bool>,
    /// `mysql_export` only: schema to run the statement in; defaults to the session database.
    #[serde(default)]
    pub database: Option<String>,
    /// Columns to write, in this order; every column when absent.
    #[serde(default)]
    pub columns: Option<Vec<ExportColumn>>,
}

impl ExportOptions {
    pub fn table_name(&self) -> &str {
        self.table_name.as_deref().filter(|t| !t.trim().is_empty()).unwrap_or(DEFAULT_TABLE_NAME)
    }

    pub fn database(&self) -> Option<&str> {
        self.database.as_deref().filter(|d| !d.trim().is_empty())
    }

    pub fn include_header(&self) -> bool {
        self.include_header.unwrap_or(true)
    }

    pub fn columns(&self) -> Option<&[ExportColumn]> {
        self.columns.as_deref()
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub rows: u64,
    pub bytes: u64,
    pub elapsed_ms: u64,
}
