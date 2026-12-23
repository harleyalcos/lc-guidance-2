//! Capitalization and splitting of student names (kept in step with src/utils/caseText.ts).

const PARTICLES: [&str; 16] = [
    "de", "del", "dela", "delas", "delos", "la", "las", "los", "san", "santa", "sta", "sto",
    "santo", "van", "von", "der",
];
const KEPT_LOWERCASE: [&str; 11] = [
    "de", "del", "dela", "delas", "delos", "la", "las", "los", "van", "von", "der",
];

fn bare(word: &str) -> String {
    word.trim_end_matches('.').to_lowercase()
}

fn is_roman(word: &str) -> bool {
    matches!(bare(word).as_str(), "ii" | "iii" | "iv")
}

fn is_suffix(word: &str) -> bool {
    is_roman(word) || matches!(bare(word).as_str(), "jr" | "sr")
}

fn is_particle(word: &str) -> bool {
    PARTICLES.contains(&bare(word).as_str())
}

fn capitalize(word: &str) -> String {
    let chars: Vec<char> = word.chars().collect();
    let mut out = String::with_capacity(word.len());
    let mut started = false;
    for (index, ch) in chars.iter().enumerate() {
        let after_hyphen = index > 0 && chars[index - 1] == '-';
        // O'Brien, but not Teacher'S
        let after_initial_apostrophe = index == 2 && matches!(chars[1], '\'' | '’');
        if ch.is_alphabetic() && (!started || after_hyphen || after_initial_apostrophe) {
            started = true;
            out.extend(ch.to_uppercase());
        } else {
            out.push(*ch);
        }
    }
    out
}

/// Tidy capitalization without damaging a name that was typed correctly ("McDonald",
/// "Reyes-Santos", "Juan III"). Only all-capitals text is lowered first.
pub fn tidy_case(value: &str) -> String {
    let has_lower = value.chars().any(char::is_lowercase);
    let has_upper = value.chars().any(char::is_uppercase);
    value
        .split_whitespace()
        .map(|word| {
            if is_roman(word) {
                word.to_uppercase()
            } else if has_lower && has_upper && KEPT_LOWERCASE.contains(&word) {
                word.to_string()
            } else if has_lower {
                capitalize(word)
            } else {
                capitalize(&word.to_lowercase())
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[derive(Debug, PartialEq, Eq)]
pub struct NameParts {
    pub first: String,
    pub last: String,
    pub middle_initial: String,
}

/// "A", "A." and "Dc." are initials, and so is "DC" beside normally written names.
/// "Jo" in "Mary Jo" is not.
fn is_initial(word: &str, name_has_lowercase: bool) -> bool {
    let letters = word.trim_end_matches('.');
    let count = letters.chars().count();
    let alphabetic = letters.chars().all(char::is_alphabetic);
    alphabetic
        && !is_suffix(word)
        && (count == 1
            || (count == 2
                && (word.ends_with('.')
                    || (name_has_lowercase && letters.chars().all(char::is_uppercase)))))
}

/// Split "Last, First M.I." or "First M.I. Last". Surname particles stay with the surname
/// (Dela Cruz, De Los Santos) and Jr./III stay with the given name.
pub fn split_name(full: &str) -> NameParts {
    let full = full.trim();
    let has_lower = full.chars().any(char::is_lowercase);
    let (mut given, last): (Vec<&str>, String) = if let Some((last, rest)) = full.split_once(',') {
        (rest.split_whitespace().collect(), tidy_case(last))
    } else {
        let mut tokens: Vec<&str> = full.split_whitespace().collect();
        if tokens.len() <= 1 {
            (Vec::new(), tidy_case(full))
        } else {
            let suffix = (tokens.len() > 2 && is_suffix(tokens[tokens.len() - 1]))
                .then(|| tokens.pop().unwrap_or_default());
            let mut start = tokens.len() - 1;
            // The first word is always part of the given name.
            while start > 1 && is_particle(tokens[start - 1]) {
                start -= 1;
            }
            let last = tidy_case(&tokens[start..].join(" "));
            let mut given = tokens[..start].to_vec();
            given.extend(suffix);
            (given, last)
        }
    };

    if given.is_empty() {
        // A single name is stored in both fields so the record still has a first and last name.
        return NameParts { first: last.clone(), last, middle_initial: String::new() };
    }
    let suffix = (given.len() > 1 && is_suffix(given[given.len() - 1]))
        .then(|| given.pop().unwrap_or_default());
    let middle_initial = (given.len() > 1 && is_initial(given[given.len() - 1], has_lower))
        .then(|| given.pop().unwrap_or_default().trim_end_matches('.').to_uppercase())
        .unwrap_or_default();
    given.extend(suffix);
    NameParts { first: tidy_case(&given.join(" ")), last, middle_initial }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn split(full: &str) -> (String, String, String) {
        let parts = split_name(full);
        (parts.last, parts.first, parts.middle_initial)
    }

    #[test]
    fn splits_filipino_surnames_suffixes_and_initials() {
        for (full, last, first, mi) in [
            ("Juan Dela Cruz", "Dela Cruz", "Juan", ""),
            ("Maria De Los Santos", "De Los Santos", "Maria", ""),
            ("Ana P. Sta. Maria", "Sta. Maria", "Ana", "P"),
            ("Juan San Jose", "San Jose", "Juan", ""),
            ("Santos, Mary Jo", "Santos", "Mary Jo", ""),
            ("Cruz, Juan Jr.", "Cruz", "Juan Jr.", ""),
            ("Cruz, Juan A. Jr.", "Cruz", "Juan Jr.", "A"),
            ("Cruz, Juan DC", "Cruz", "Juan", "DC"),
            ("Jose Rizal III", "Rizal", "Jose III", ""),
            ("CRUZ, JUAN A.", "Cruz", "Juan", "A"),
            ("dela cruz, juan", "Dela Cruz", "Juan", ""),
            ("Santos, Ana", "Santos", "Ana", ""),
            ("Madonna", "Madonna", "Madonna", ""),
        ] {
            assert_eq!(split(full), (last.into(), first.into(), mi.into()), "{full}");
        }
    }

    #[test]
    fn splitting_its_own_output_changes_nothing() {
        for full in ["Juan Dela Cruz", "Cruz, Juan A. Jr.", "Cruz, Juan DC", "SANTOS, MARY JO"] {
            let (last, first, mi) = split(full);
            assert_eq!(split(format!("{last}, {first} {mi}").trim()), (last, first, mi));
        }
    }

    #[test]
    fn keeps_correct_capitals() {
        for (typed, tidy) in [
            ("McDonald", "McDonald"),
            ("mr. dela rosa", "Mr. Dela Rosa"),
            ("Mr. dela Rosa", "Mr. dela Rosa"),
            ("o'brien", "O'Brien"),
            ("reyes-santos", "Reyes-Santos"),
            ("jose iii", "Jose III"),
            ("PEÑA", "Peña"),
            ("teacher's report", "Teacher's Report"),
        ] {
            assert_eq!(tidy_case(typed), tidy);
        }
    }
}
