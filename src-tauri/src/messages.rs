//! Every text the host itself can show or return: notification bodies and the errors of
//! the host commands. The UI shows them as they are, so they are short Italian sentences,
//! kept in this one file (the Rust side cannot import the catalogue in `src/i18n`).
//!
//! The product name is not here: it comes from `productName` in `tauri.conf.json`.

use pk_core::Phase;

// --- Database ---------------------------------------------------------------

pub const DB_NEWER_VERSION: &str =
    "Il database è stato creato da una versione più recente dell'app: aggiornala e riprova.";
pub const DB_UNKNOWN_PHASE: &str = "Fase sconosciuta nel database";

// --- Startup ----------------------------------------------------------------

pub const STARTUP_NO_DATA_DIR: &str = "Non riesco a creare la cartella dei dati";
pub const STARTUP_DB_FAILED: &str = "Non riesco ad aprire il database";
pub const STARTUP_HINT: &str =
    "L'app non può partire senza i suoi dati. Il file non è stato modificato.";
#[cfg(desktop)]
pub const STARTUP_ALREADY_RUNNING: &str =
    "L'app è già aperta e sta usando questi dati. Usa la finestra già aperta, oppure chiudila prima di riaprire l'app.";

// --- Commands ---------------------------------------------------------------

pub const NOT_READY: &str = "L'app non è ancora pronta. Riprova tra un momento.";
#[cfg(mobile)]
pub const MINI_UNSUPPORTED: &str = "La mini finestra non è disponibile su questo dispositivo.";
#[cfg(desktop)]
pub const MINI_FAILED: &str = "Non riesco ad aprire la mini finestra";
pub const EXPORT_FAILED: &str = "Non riesco a preparare l'esportazione.";
pub const FILE_WRITE_FAILED: &str = "Non riesco a scrivere il file";
pub const FILE_READ_FAILED: &str = "Non riesco a leggere il file";
pub const FILE_TOO_LARGE: &str = "Il file è troppo grande (massimo 50 MB).";
pub const FILE_NOT_TEXT: &str = "Il file non è un testo valido.";
pub const CHARACTER_TOO_LARGE: &str = "Il personaggio è troppo grande (massimo 80 KB).";
pub const CHARACTER_NOT_VALID: &str = "Questo non è un personaggio da esportare.";
pub const CHARACTER_FILE_NAME: &str =
    "Il nome del file deve finire con .json (per esempio gatto.pkc.json).";
pub const SOUND_PACK_TOO_LARGE: &str = "Il pacchetto di suoni è troppo grande (massimo 6,5 MB).";
pub const SOUND_PACK_NOT_VALID: &str = "Questo non è un pacchetto di suoni da esportare.";
pub const SOUND_PACK_FILE_NAME: &str =
    "Il nome del file deve finire con .json (per esempio miagolii.pks.json).";

// --- Notifications ----------------------------------------------------------

/// Body of the system notification shown when `ended` reaches zero.
pub fn phase_completed(ended: Phase, next: Phase, auto_started: bool) -> &'static str {
    match (ended, next, auto_started) {
        (Phase::Focus, Phase::LongBreak, false) => "Focus completato. Tempo di una pausa lunga!",
        (Phase::Focus, Phase::LongBreak, true) => "Focus completato. La pausa lunga è iniziata.",
        (Phase::Focus, _, false) => "Focus completato. Tempo di pausa!",
        (Phase::Focus, _, true) => "Focus completato. La pausa è iniziata.",
        (_, _, false) => "Pausa finita. Si riparte?",
        (_, _, true) => "Pausa finita. Il focus è ripartito.",
    }
}

/// Body of the system notification for an available update (the title is the product name).
#[cfg(desktop)]
pub fn update_available(version: &str) -> String {
    format!("È disponibile la versione {version}. Apri l'app per aggiornare.")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notification_text_follows_the_phase_that_ended() {
        assert_eq!(
            phase_completed(Phase::Focus, Phase::ShortBreak, false),
            "Focus completato. Tempo di pausa!"
        );
        assert_eq!(
            phase_completed(Phase::Focus, Phase::LongBreak, false),
            "Focus completato. Tempo di una pausa lunga!"
        );
        assert_eq!(
            phase_completed(Phase::ShortBreak, Phase::Focus, false),
            "Pausa finita. Si riparte?"
        );
        assert_eq!(
            phase_completed(Phase::LongBreak, Phase::Focus, false),
            "Pausa finita. Si riparte?"
        );
    }

    #[test]
    fn notification_text_says_when_the_next_phase_already_runs() {
        assert_eq!(
            phase_completed(Phase::Focus, Phase::ShortBreak, true),
            "Focus completato. La pausa è iniziata."
        );
        assert_eq!(
            phase_completed(Phase::Focus, Phase::LongBreak, true),
            "Focus completato. La pausa lunga è iniziata."
        );
        assert_eq!(
            phase_completed(Phase::LongBreak, Phase::Focus, true),
            "Pausa finita. Il focus è ripartito."
        );
    }
}
