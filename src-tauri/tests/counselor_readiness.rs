//! Regressions found while preparing the app for the guidance office.
#[cfg(test)]
mod tests {
    use lc_guidance_lib::{
        commands,
        db::{backup, photos, recovery, repository::CaseRepository, schema::initialize_schema, startup, DbState},
        models::{CasePayload, ImportRow},
    };
    use rusqlite::Connection;
    use std::path::PathBuf;
    use tauri::Manager;

    struct TempDir(PathBuf);
    impl TempDir {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("lcgo-ready-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    const PHOTO: &str = r#"[{"name":"note.png","created_at":"2026-10-13","data":"data:image/png;base64,QUJD"}]"#;

    fn payload(proofs: &str) -> CasePayload {
        serde_json::from_value(serde_json::json!({
            "firstName":"Ana","lastName":"Santos","middleInitial":"","level":"Grade 8","section":"A","adviser":"Teacher",
            "date":"2026-10-13","dateFiled":"2026-10-13","case":"Bullying","description":"Made up","sanction":"","progress":"Pending",
            "proofs":proofs,"title":"","groupId":null,
            "students":[{"firstName":"Ana","lastName":"Santos","middleInitial":"","level":"Grade 8","section":"A","adviser":"Teacher","role":"Respondent"}]
        }))
        .unwrap()
    }

    fn memory() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch("PRAGMA foreign_keys = ON").unwrap();
        initialize_schema(&connection).unwrap();
        connection
    }

    fn app(state: DbState) -> tauri::App<tauri::test::MockRuntime> {
        tauri::test::mock_builder()
            .manage(state)
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap()
    }

    fn import_row(name: &str, date: &str) -> ImportRow {
        serde_json::from_value(serde_json::json!({
            "id":"","full_name":name,"first_name":"","last_name":"","middle_initial":"","date":date,"case":"Bullying",
            "sanction":"","progress":"Pending","level":"8","section":"A","adviser":"","description":"","students":"[]",
            "proofs":"[]","title":"","date_filed":"","is_duplicate":false,"existing_case":null,"has_errors":false,"errors":[]
        }))
        .unwrap()
    }

    #[test]
    fn lists_leave_photos_out_and_saving_a_listed_case_keeps_them() {
        let connection = memory();
        let id = CaseRepository::insert(&connection, &payload(PHOTO)).unwrap();

        let listed = CaseRepository::get_cases(&connection, None, None).unwrap().remove(0);
        assert!(!listed.proofs.contains("base64") && listed.proofs.contains("note.png"));

        // What every list screen sends back when only the status changes.
        CaseRepository::update(&connection, id, &payload(&listed.proofs), None).unwrap();
        let full = CaseRepository::find_with_photos(&connection, id).unwrap().unwrap();
        assert_eq!(full.proofs, PHOTO);

        CaseRepository::update(&connection, id, &payload("[]"), None).unwrap();
        assert_eq!(photos::load(&connection, id).unwrap(), None);
    }

    #[test]
    fn photos_from_the_previous_version_are_moved_once() {
        let connection = memory();
        let id = CaseRepository::insert(&connection, &payload("[]")).unwrap();
        connection
            .execute("UPDATE cases SET proofs = ?1 WHERE id = ?2", rusqlite::params![PHOTO, id])
            .unwrap();
        connection.execute_batch("PRAGMA user_version = 1").unwrap();
        for _ in 0..2 {
            initialize_schema(&connection).unwrap();
            assert_eq!(photos::load(&connection, id).unwrap().as_deref(), Some(PHOTO));
        }
        let stored: String = connection.query_row("SELECT proofs FROM cases", [], |r| r.get(0)).unwrap();
        assert!(!stored.contains("base64"));
    }

    #[test]
    fn a_damaged_database_opens_the_recovery_screen_and_a_backup_restores_it() {
        let temp = TempDir::new();
        let (db_path, backups) = (temp.0.join("guidance.db"), temp.0.join("backups"));
        {
            let state = startup::open_state(db_path.clone(), backups.clone()).unwrap();
            let connection = state.connection.lock().unwrap();
            CaseRepository::insert(&connection, &payload(PHOTO)).unwrap();
            backup::snapshot(&connection, &backups, "auto").unwrap();
        }
        std::fs::write(&db_path, b"this is not a database at all, only damaged bytes").unwrap();

        let state = startup::open_state(db_path.clone(), backups.clone()).unwrap();
        // The scheduled backup must not run on the empty stand-in.
        backup::run_scheduled(&state, &state.connection.lock().unwrap(), true);
        let app = app(state);
        assert!(commands::check_setup_complete(app.state()).is_err());
        let status = commands::get_startup_status(app.state()).unwrap().unwrap();
        assert!(status.problem.damaged);
        assert_eq!(status.backups.len(), 1);

        let name = status.backups[0].filename.clone();
        assert!(tauri::async_runtime::block_on(commands::recover_database(app.state(), Some("backup_../x".into()))).is_err());
        tauri::async_runtime::block_on(commands::recover_database(app.state(), Some(name))).unwrap();
        assert!(commands::get_startup_status(app.state()).unwrap().is_none());
        let connection = Connection::open(&db_path).unwrap();
        assert_eq!(CaseRepository::find_with_photos(&connection, 1).unwrap().unwrap().proofs, PHOTO);
        let kept = std::fs::read_dir(&temp.0).unwrap().flatten()
            .any(|e| e.file_name().to_string_lossy().starts_with("guidance-damaged-"));
        assert!(kept, "the damaged file is kept");
    }

    #[test]
    fn a_newer_database_is_never_offered_for_replacement() {
        let temp = TempDir::new();
        let db_path = temp.0.join("guidance.db");
        Connection::open(&db_path).unwrap().execute_batch("CREATE TABLE t(x); PRAGMA user_version = 99").unwrap();
        let app = app(startup::open_state(db_path, temp.0.join("backups")).unwrap());
        assert!(!commands::get_startup_status(app.state()).unwrap().unwrap().problem.damaged);
        assert!(tauri::async_runtime::block_on(commands::recover_database(app.state(), None)).is_err());
    }

    #[test]
    fn import_reads_short_years_and_flags_impossible_dates() {
        let connection = memory();
        let mut row = import_row("Juan Dela Cruz", "08/15/24");
        row.validate(&connection);
        assert_eq!((row.date.as_str(), row.last_name.as_str(), row.has_errors), ("2024-08-15", "Dela Cruz", false));
        for bad in ["2099-01-01", "0024-08-15", "1899-12-30"] {
            let mut row = import_row("Santos, Ana", bad);
            row.validate(&connection);
            assert!(row.has_errors, "{bad}");
        }
    }

    #[test]
    fn a_row_repeated_in_the_file_is_not_called_an_existing_case() {
        let app = app(DbState::new(memory()));
        app.state::<DbState>().security.lock().unwrap().authenticated = true;
        let rows = vec![import_row("Santos, Ana", "2026-10-13"), import_row("Santos, Ana", "2026-10-13")];
        let checked = tauri::async_runtime::block_on(commands::validate_import_rows(app.state(), rows)).unwrap();
        assert!(!checked[0].is_duplicate && checked[1].is_duplicate);
        assert_eq!(checked[1].existing_case.as_ref().unwrap().id, 0);
    }

    #[test]
    fn a_recovery_code_resets_the_pin_without_email() {
        let app = app(DbState::new(memory()));
        let code = commands::complete_setup(app.state(), "246810".into(), "".into(), "".into(), "".into()).unwrap();
        assert!(!commands::verify_recovery_code(app.state(), "AAAA-AAAA-AAAA-AAAA".into()).unwrap());
        assert!(commands::reset_pin(app.state(), "135790".into()).is_err());
        assert!(commands::verify_recovery_code(app.state(), code.to_lowercase().replace('-', " ")).unwrap());
        commands::reset_pin(app.state(), "135790".into()).unwrap();
        assert!(commands::verify_pin(app.state(), "135790".into()).unwrap());

        let newer = commands::create_recovery_code(app.state(), "135790".into()).unwrap();
        assert!(!commands::verify_recovery_code(app.state(), code).unwrap());
        assert!(commands::verify_recovery_code(app.state(), newer).unwrap());
    }

    #[test]
    fn guidance_ai_cannot_read_names_notes_or_other_tables_by_default() {
        let app = app(DbState::new(memory()));
        app.state::<DbState>().security.lock().unwrap().authenticated = true;
        commands::add_case(app.state(), payload(PHOTO)).unwrap();
        let ask = |sql: &str| commands::query_database_for_ai(app.state(), sql.into());
        for sql in [
            "SELECT * FROM cases",
            "SELECT last_name FROM cases",
            "SELECT COUNT(*) FROM cases WHERE last_name LIKE 'S%'",
            "SELECT x.description FROM (SELECT * FROM cases) x",
            "SELECT json_extract(j.value, '$.lastName') FROM cases, json_each(cases.students) j",
        ] {
            assert!(ask(sql).unwrap_err().contains("not shared"), "{sql}");
        }
        assert_eq!(ask("SELECT level, COUNT(*) AS n FROM cases GROUP BY level").unwrap()[0]["n"], 1);
        assert_eq!(ask("SELECT COUNT(*) AS n FROM cases, json_each(cases.student_roles)").unwrap()[0]["n"], 1);

        commands::set_ai_private_details(app.state(), true).unwrap();
        assert_eq!(ask("SELECT last_name FROM cases").unwrap()[0]["last_name"], "Santos");
        for sql in ["SELECT data FROM case_photos", "SELECT content FROM ai_messages", "SELECT * FROM \"app_config\""] {
            assert!(ask(sql).is_err(), "{sql}");
        }
        // The restriction must not outlive the AI query.
        assert_eq!(commands::get_cases(app.state(), None, None).unwrap().len(), 1);
    }

    #[test]
    fn backups_are_copied_to_a_second_folder_and_safety_copies_are_limited() {
        let temp = TempDir::new();
        let (backups, second) = (temp.0.join("backups"), temp.0.join("usb"));
        let connection = memory();
        CaseRepository::insert(&connection, &payload(PHOTO)).unwrap();
        for _ in 0..7 {
            backup::safety_snapshot(&connection, &backups).unwrap();
        }
        assert_eq!(std::fs::read_dir(&backups).unwrap().count(), backup::SAFETY_RETENTION);

        let policy = backup::BackupPolicy { retention: 2, copy_folder: Some(second.to_string_lossy().into()), ..Default::default() };
        let name = backup::snapshot(&connection, &backups, "auto").unwrap();
        assert!(backup::copy_to_second_folder(&backups, &name, &policy).unwrap_err().contains("not to"));
        std::fs::create_dir(&second).unwrap();
        std::fs::write(second.join("homework.txt"), "keep").unwrap();
        for _ in 0..3 {
            let name = backup::snapshot(&connection, &backups, "auto").unwrap();
            backup::copy_to_second_folder(&backups, &name, &policy).unwrap();
        }
        let copies: Vec<_> = std::fs::read_dir(&second).unwrap().flatten().map(|e| e.path()).collect();
        assert_eq!(copies.len(), 3, "two backups and the unrelated file");
        let copy = copies.iter().find(|p| p.extension().is_some_and(|e| e == "db")).unwrap();
        assert!(recovery::load_checked(copy).is_ok());
    }
}
