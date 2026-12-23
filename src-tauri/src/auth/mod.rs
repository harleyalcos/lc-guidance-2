use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use rand::{thread_rng, Rng};
use rand_core::OsRng;

pub fn validate_pin(pin: &str) -> Result<(), String> {
    if pin.len() == 6 && pin.chars().all(|c| c.is_ascii_digit()) {
        Ok(())
    } else {
        Err("PIN must be exactly 6 digits".to_string())
    }
}

pub fn hash_secret(secret: &str) -> Result<String, String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(secret.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|_| "Failed to secure credentials".to_string())
}

pub fn verify_secret(secret: &str, hash: &str) -> Result<bool, String> {
    let parsed_hash =
        PasswordHash::new(hash).map_err(|_| "Stored credential is invalid".to_string())?;
    Ok(Argon2::default()
        .verify_password(secret.as_bytes(), &parsed_hash)
        .is_ok())
}

pub fn generate_otp() -> String {
    let value: u32 = thread_rng().gen_range(0..1_000_000);
    format!("{value:06}")
}

/// Letters and digits that are not easily confused on paper (no I, L, O, 0 or 1).
const RECOVERY_ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/// A one-page-of-paper alternative to email recovery, such as "7KQM-X2PA-9DHT-VWCE".
pub fn generate_recovery_code() -> String {
    let mut random = OsRng;
    (0..4)
        .map(|_| {
            (0..4)
                .map(|_| RECOVERY_ALPHABET[random.gen_range(0..RECOVERY_ALPHABET.len())] as char)
                .collect::<String>()
        })
        .collect::<Vec<_>>()
        .join("-")
}

/// Accept the code however it is typed: lower case, without dashes, or with spaces.
pub fn normalize_recovery_code(code: &str) -> String {
    code.chars()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>()
        .to_uppercase()
}

/// Login and verified grants live only in this process; never persist authorization.
#[derive(Default)]
pub struct SecurityState {
    pub authenticated: bool,
    pub failures: u32,
    pub locked_until: Option<chrono::DateTime<chrono::Utc>>,
    pub grants: std::collections::HashMap<String, chrono::DateTime<chrono::Utc>>,
}

impl SecurityState {
    pub fn check_attempt(&mut self) -> Result<(), String> {
        if let Some(until) = self.locked_until {
            if until > chrono::Utc::now() {
                return Err(
                    "Too many incorrect PINs. Please wait one minute and try again.".into(),
                );
            }
            self.locked_until = None;
            self.failures = 0;
        }
        Ok(())
    }
    pub fn record_attempt(&mut self, valid: bool) {
        if valid {
            self.failures = 0;
            self.locked_until = None;
        } else {
            self.failures += 1;
            if self.failures >= 5 {
                self.locked_until = Some(chrono::Utc::now() + chrono::Duration::minutes(1));
            }
        }
    }
    pub fn has_grant(&self, purpose: &str) -> bool {
        self.grants
            .get(purpose)
            .is_some_and(|expiry| *expiry > chrono::Utc::now())
    }
    pub fn revoke(&mut self) {
        self.authenticated = false;
        self.grants.clear();
    }
}
