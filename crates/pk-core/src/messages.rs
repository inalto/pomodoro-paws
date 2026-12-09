//! Every message the core can return (`Response::Error`, `ImportReport::errors`).
//!
//! The UI shows these to the user as they are, so they are short Italian sentences, and
//! they live in this one file so a translation only has to touch it.
//!
//! Nothing technical is ever appended to them (a parser or database error is English and
//! means nothing to the user): that text goes to `Engine::last_error_detail`, which hosts
//! write to their log.

pub const INVALID_REQUEST: &str = "Richiesta non valida";
pub const SELECT_PHASE_NOT_IDLE: &str =
    "Puoi cambiare fase solo quando il timer è fermo: usa Reset o Salta.";
pub const INVALID_DATE: &str = "Data non valida: usa il formato AAAA-MM-GG.";
pub const UNKNOWN_SESSION: &str = "Sessione non trovata.";
pub const STORAGE_FAILED: &str = "Non riesco a salvare i dati: lo spazio potrebbe essere esaurito.";

pub const IMPORT_NOT_JSON: &str = "Il file non è un JSON valido.";
pub const IMPORT_FOREIGN: &str = "Il file non è un'esportazione di questa app.";
pub const IMPORT_NEWER_VERSION: &str =
    "Il file è stato creato da una versione più recente dell'app: aggiornala e riprova.";
pub const IMPORT_MALFORMED: &str = "Il file è incompleto o danneggiato.";
pub const IMPORT_SESSION: &str = "Sessione";
pub const IMPORT_GOAL: &str = "Obiettivo";
pub const IMPORT_EMPTY_ID: &str = "id mancante";
pub const IMPORT_NEGATIVE_DURATION: &str = "durata negativa";
pub const IMPORT_DURATION_TOO_LONG: &str = "durata troppo lunga";
pub const IMPORT_ENDS_BEFORE_START: &str = "fine precedente all'inizio";
pub const IMPORT_BAD_TIMESTAMP: &str = "data e ora fuori dal calendario";
pub const IMPORT_BAD_OFFSET: &str = "fuso orario non valido";
pub const IMPORT_BAD_DATE: &str = "data non valida";
pub const IMPORT_MORE_ERRORS: &str = "altri errori";
