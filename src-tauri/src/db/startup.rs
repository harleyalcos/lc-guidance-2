//! Opening the database at launch, and getting back to work when the file is damaged.

use super::{backup, open_db, recovery, schema, DbResult, DbState};
use rusqlite::{Connection, ErrorCode, OpenFlags};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, serde::Serialize)]
pub struct StartupProblem {
    /// True when the file itself is damaged, so restoring a backup is the right fix.
    pub damaged: bool,
    pub detail: String,
}

/// Ask SQLite whether the file itself is broken. A locked file, a full disk or a database
/// from a newer version is not damage, and restoring over it would lose good records.
fn is_damaged(path: &Path) -> bool {
    let check = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).and_then(
        |connection| {
            connection.query_row("PRAGMA quick_check(1)", [], |row| row.get::<_, String>(0))
        },
    );
    match check {
        Ok(result) => result != "ok",
        Err(error) => matches!(
            error.sqlite_error_code(),
            Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt)
        ),
    }
}

fn open_ready(path: &Path) -> DbResult<Connection> {
    let connection = open_db(path)?;
    schema::initialize_schema(&connection)?;
    crate::secrets::protect_stored(&connection)?;
    Ok(connection)
}

/// Never fails because of the database file: the window must open to explain a problem.
pub fn open_state(db_path: PathBuf, backup_dir: PathBuf) -> DbResult<DbState> {
    let (connection, problem) = match open_ready(&db_path) {
        Ok(connection) => (connection, None),
        Err(error) => (
            Connection::open_in_memory()?,
            Some(StartupProblem {
                damaged: is_damaged(&db_path),
                detail: error.to_string(),
            }),
        ),
    };
    let mut state = DbState::new(connection);
    state.backup_dir = Some(backup_dir);
    state.db_path = Some(db_path);
    state.startup_problem = std::sync::Mutex::new(problem);
    Ok(state)
}

fn beside(path: &Path, name: &str) -> PathBuf {
    path.with_file_name(name)
}

/// Replace a damaged database with a backup (or an empty database). The damaged file is
/// renamed, never deleted, so a technician can still try to read it.
pub fn recover(state: &DbState, backup: Option<&Path>) -> Result<(), String> {
    // Same lock order as everywhere else: the connection first.
    let mut live = state.connection.lock().map_err(|e| e.to_string())?;
    let mut problem = state.startup_problem.lock().map_err(|e| e.to_string())?;
    if !problem.as_ref().is_some_and(|p| p.damaged) {
        return Err("The database does not need to be recovered.".into());
    }
    let db_path = state.db_path.as_ref().ok_or("The database folder is unknown.")?;
    let prepared = beside(db_path, "guidance-recovering.db");
    let _ = std::fs::remove_file(&prepared);

    // Build and check the replacement completely before touching the damaged file.
    let build = || -> Result<(), String> {
        let mut target = Connection::open(&prepared).map_err(|e| e.to_string())?;
        match backup {
            Some(source) => {
                let checked = recovery::load_checked(source)?;
                backup::copy_database(&checked, &mut target)?;
            }
            None => schema::initialize_schema(&target).map_err(|e| e.to_string())?,
        }
        target.close().map_err(|(_, e)| e.to_string())
    };
    if let Err(error) = build() {
        let _ = std::fs::remove_file(&prepared);
        return Err(error);
    }

    let stamp = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S");
    let kept = beside(db_path, &format!("guidance-damaged-{stamp}.db"));
    std::fs::rename(db_path, &kept)
        .map_err(|e| format!("The damaged database could not be moved aside: {e}"))?;
    // A leftover journal belongs to the damaged file and must not be applied to the new one.
    for suffix in ["-journal", "-wal", "-shm"] {
        let mut side = db_path.as_os_str().to_owned();
        side.push(suffix);
        let mut kept_side = kept.as_os_str().to_owned();
        kept_side.push(suffix);
        let _ = std::fs::rename(side, kept_side);
    }
    let opened = std::fs::rename(&prepared, db_path)
        .map_err(|e| e.to_string())
        .and_then(|_| open_ready(db_path).map_err(|e| e.to_string()));
    let connection = opened.map_err(|error| {
        let _ = std::fs::rename(&kept, db_path);
        format!("The recovered database could not be opened: {error}")
    })?;
    *live = connection;
    *problem = None;
    Ok(())
}
