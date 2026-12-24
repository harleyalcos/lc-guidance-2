//! Attached photos live in `case_photos`, away from the case rows. Lists and startup never
//! read image data; `cases.proofs` keeps only each photo's name and date, marked `omitted`.

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

/// Split an attachment list into the summary kept on the case and the full list, if any.
fn split(proofs: &str) -> Result<(String, Option<String>), String> {
    let items: Vec<Value> = if proofs.trim().is_empty() {
        Vec::new()
    } else {
        serde_json::from_str(proofs).map_err(|_| "Attachments must be a valid list.")?
    };
    if items.is_empty() {
        return Ok(("[]".into(), None));
    }
    let summary: Vec<Value> = items
        .iter()
        .map(|item| {
            json!({
                "name": item.get("name").cloned().unwrap_or_else(|| json!("")),
                "created_at": item.get("created_at").cloned().unwrap_or(Value::Null),
                "omitted": true,
            })
        })
        .collect();
    Ok((Value::from(summary).to_string(), Some(proofs.to_string())))
}

fn omitted_count(proofs: &str) -> (usize, usize) {
    let items: Vec<Value> = serde_json::from_str(proofs).unwrap_or_default();
    let omitted = items
        .iter()
        .filter(|item| item.get("omitted").and_then(Value::as_bool) == Some(true))
        .count();
    (omitted, items.len())
}

/// Save a case's photos. A list whose photos were left out by a list query means
/// "unchanged", so saving a case from any screen can never erase its attachments.
pub fn save(connection: &Connection, case_id: i64, proofs: &str) -> Result<(), String> {
    match omitted_count(proofs) {
        (0, _) => {}
        (omitted, total) if omitted == total => return Ok(()),
        _ => return Err("Reopen this case before changing its photos.".into()),
    }
    let (summary, full) = split(proofs)?;
    match full {
        Some(data) => connection.execute(
            "INSERT INTO case_photos (case_id, data) VALUES (?1, ?2)
             ON CONFLICT(case_id) DO UPDATE SET data = excluded.data",
            params![case_id, data],
        ),
        None => connection.execute("DELETE FROM case_photos WHERE case_id = ?1", params![case_id]),
    }
    .map_err(|e| e.to_string())?;
    connection
        .execute(
            "UPDATE cases SET proofs = ?1 WHERE id = ?2",
            params![summary, case_id],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn load(connection: &Connection, case_id: i64) -> Result<Option<String>, String> {
    connection
        .query_row(
            "SELECT data FROM case_photos WHERE case_id = ?1",
            params![case_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())
}

/// Move photos stored on case rows by v0.1.12 and earlier. Runs at startup and on every
/// restored backup; it does nothing once the photos have moved.
pub fn move_out_of_cases(connection: &Connection) -> Result<(), String> {
    let ids: Vec<i64> = connection
        .prepare(r#"SELECT id FROM cases WHERE length(proofs) > 2 AND instr(proofs, '"data"') > 0"#)
        .and_then(|mut statement| {
            statement
                .query_map([], |row| row.get(0))?
                .collect::<Result<_, _>>()
        })
        .map_err(|e| e.to_string())?;
    for id in ids {
        let proofs: String = connection
            .query_row("SELECT proofs FROM cases WHERE id = ?1", [id], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        // Unreadable attachment text is left exactly as it is.
        if serde_json::from_str::<Vec<Value>>(&proofs).is_ok() {
            save(connection, id, &proofs)?;
        }
    }
    Ok(())
}
