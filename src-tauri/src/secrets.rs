//! The Gmail app password and Gemini key are encrypted for the signed-in Windows user
//! (DPAPI), so a copied database, export or backup does not reveal them. On other systems,
//! used only for development, they are stored as they are.

const PREFIX: &str = "dpapi:";
const SECRET_KEYS: [&str; 2] = ["smtp_password", "gemini_api_key"];

#[cfg(windows)]
mod platform {
    use std::ffi::c_void;

    #[repr(C)]
    struct Blob {
        len: u32,
        data: *mut u8,
    }

    /// Fail instead of showing a Windows prompt.
    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            input: *const Blob,
            description: *const u16,
            entropy: *const Blob,
            reserved: *const c_void,
            prompt: *const c_void,
            flags: u32,
            output: *mut Blob,
        ) -> i32;
        fn CryptUnprotectData(
            input: *const Blob,
            description: *mut *mut u16,
            entropy: *const Blob,
            reserved: *const c_void,
            prompt: *const c_void,
            flags: u32,
            output: *mut Blob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(memory: *mut c_void) -> *mut c_void;
    }

    fn run(input: &[u8], protect: bool) -> Option<Vec<u8>> {
        // DPAPI only reads the input, although the structure's pointer is not const.
        let source = Blob {
            len: u32::try_from(input.len()).ok()?,
            data: input.as_ptr() as *mut u8,
        };
        let mut output = Blob {
            len: 0,
            data: std::ptr::null_mut(),
        };
        // SAFETY: `source` points at `input` for the whole call, every optional argument is
        // null, and `output` is only read and freed after the call reports success.
        unsafe {
            let ok = if protect {
                CryptProtectData(
                    &source,
                    std::ptr::null(),
                    std::ptr::null(),
                    std::ptr::null(),
                    std::ptr::null(),
                    CRYPTPROTECT_UI_FORBIDDEN,
                    &mut output,
                )
            } else {
                CryptUnprotectData(
                    &source,
                    std::ptr::null_mut(),
                    std::ptr::null(),
                    std::ptr::null(),
                    std::ptr::null(),
                    CRYPTPROTECT_UI_FORBIDDEN,
                    &mut output,
                )
            };
            if ok == 0 || output.data.is_null() {
                return None;
            }
            let bytes = std::slice::from_raw_parts(output.data, output.len as usize).to_vec();
            LocalFree(output.data.cast());
            Some(bytes)
        }
    }

    pub fn protect(value: &str) -> Option<Vec<u8>> {
        run(value.as_bytes(), true)
    }

    pub fn unprotect(bytes: &[u8]) -> Option<String> {
        String::from_utf8(run(bytes, false)?).ok()
    }
}

#[cfg(windows)]
fn seal(value: &str) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    platform::protect(value)
        .map(|bytes| format!("{PREFIX}{}", STANDARD.encode(bytes)))
        .ok_or_else(|| "Windows could not encrypt this setting, so it was not saved.".into())
}

#[cfg(not(windows))]
fn seal(value: &str) -> Result<String, String> {
    Ok(value.to_string())
}

#[cfg(windows)]
fn open(sealed: &str) -> Option<String> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    platform::unprotect(&STANDARD.decode(sealed).ok()?)
}

#[cfg(not(windows))]
fn open(_sealed: &str) -> Option<String> {
    None
}

pub fn save(connection: &rusqlite::Connection, key: &str, value: &str) -> Result<(), String> {
    let stored = if value.is_empty() {
        String::new()
    } else {
        seal(value)?
    };
    crate::commands::set_config(connection, key, &stored)
}

/// `None` when nothing is saved, or when it was encrypted by another Windows account (for
/// example a backup restored on a new computer) and has to be entered again.
pub fn load(connection: &rusqlite::Connection, key: &str) -> Result<Option<String>, String> {
    let stored = crate::commands::get_config(connection, key)?.filter(|value| !value.is_empty());
    Ok(stored.and_then(|value| match value.strip_prefix(PREFIX) {
        Some(sealed) => open(sealed),
        None => Some(value),
    }))
}

/// Encrypt values saved as plain text by v0.1.12 and earlier.
pub fn protect_stored(connection: &rusqlite::Connection) -> Result<(), String> {
    for key in SECRET_KEYS {
        if let Some(value) = crate::commands::get_config(connection, key)? {
            if !value.is_empty() && !value.starts_with(PREFIX) {
                save(connection, key, &value)?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn database() -> rusqlite::Connection {
        let connection = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::schema::initialize_schema(&connection).unwrap();
        connection
    }

    #[test]
    fn secrets_round_trip_and_older_plain_text_still_loads() {
        let connection = database();
        save(&connection, "gemini_api_key", "made-up-key").unwrap();
        assert_eq!(load(&connection, "gemini_api_key").unwrap().as_deref(), Some("made-up-key"));
        crate::commands::set_config(&connection, "smtp_password", "madeuppassword16").unwrap();
        protect_stored(&connection).unwrap();
        assert_eq!(load(&connection, "smtp_password").unwrap().as_deref(), Some("madeuppassword16"));
        save(&connection, "gemini_api_key", "").unwrap();
        assert_eq!(load(&connection, "gemini_api_key").unwrap(), None);
    }

    #[test]
    fn a_secret_from_another_computer_counts_as_missing() {
        let connection = database();
        crate::commands::set_config(&connection, "smtp_password", "dpapi:AAAA").unwrap();
        assert_eq!(load(&connection, "smtp_password").unwrap(), None);
    }

    #[cfg(windows)]
    #[test]
    fn windows_never_stores_the_plain_secret() {
        let connection = database();
        save(&connection, "smtp_password", "madeuppassword16").unwrap();
        let stored = crate::commands::get_config(&connection, "smtp_password").unwrap().unwrap();
        assert!(stored.starts_with(PREFIX) && !stored.contains("madeuppassword16"));
    }
}
