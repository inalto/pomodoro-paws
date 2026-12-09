//! One running app per data directory (desktop).
//!
//! Each process keeps the timer in memory and writes it to the database: two of them on
//! the same file would run two timers that overwrite each other. Two things prevent it:
//!
//! - the single-instance plugin (registered in `lib.rs`): launching the app again hands
//!   over to the copy that is running, which comes to the front, and the new one exits
//!   before it opens anything. The plugin tells copies apart by the app identifier, so it
//!   is left out when `POMODORO_PAWS_DATA_DIR` chooses another directory (portable
//!   installs, tests): those must be able to run next to the installed app;
//! - [`claim`], always: an exclusive lock on a file in the data directory, held for as
//!   long as the process lives. Whatever the plugin cannot see (another session of the
//!   same user, two portable copies on one directory) stops here, before the database is
//!   opened. The system releases the lock when the process ends, however it ends.

use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::path::Path;

/// File name of the lock inside the data directory. It stays there, empty, between runs.
pub const LOCK_FILE_NAME: &str = "pomodoro-paws.lock";

/// Proof that this process is the one using the data directory. Dropping it frees the
/// directory for another process.
#[derive(Debug)]
pub struct DataDirLock {
    _file: File,
}

#[derive(Debug)]
pub enum Claim {
    Held(DataDirLock),
    /// Another running process holds the directory.
    Taken,
    /// The lock could not even be tried (a file system without locks, a read-only
    /// directory). Not a reason to refuse to start: the database decides what works.
    Unavailable(io::Error),
}

/// Tries to make this process the only user of `dir`. Never blocks.
pub fn claim(dir: &Path) -> Claim {
    let opened = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(dir.join(LOCK_FILE_NAME));
    let file = match opened {
        Ok(file) => file,
        Err(error) => return Claim::Unavailable(error),
    };
    match file.try_lock() {
        Ok(()) => Claim::Held(DataDirLock { _file: file }),
        Err(TryLockError::WouldBlock) => Claim::Taken,
        Err(TryLockError::Error(error)) => Claim::Unavailable(error),
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;

    #[test]
    fn a_data_directory_has_one_owner_at_a_time() {
        let dir = TempDir::new().unwrap();

        let first = claim(dir.path());
        assert!(matches!(first, Claim::Held(_)), "{first:?}");
        // What a second copy of the app started on the same directory finds.
        assert!(matches!(claim(dir.path()), Claim::Taken));
        assert!(
            matches!(claim(dir.path()), Claim::Taken),
            "asking again changes nothing"
        );

        // The first copy is closed (or crashed: the system drops its lock either way).
        drop(first);
        let next = claim(dir.path());
        assert!(matches!(next, Claim::Held(_)), "{next:?}");
    }

    #[test]
    fn different_data_directories_do_not_exclude_each_other() {
        let (installed, portable) = (TempDir::new().unwrap(), TempDir::new().unwrap());
        let _installed = claim(installed.path());
        assert!(matches!(claim(portable.path()), Claim::Held(_)));
    }

    #[test]
    fn a_directory_that_cannot_hold_the_lock_file_is_reported_not_refused() {
        let dir = TempDir::new().unwrap();
        let missing = dir.path().join("non-esiste");
        assert!(matches!(claim(&missing), Claim::Unavailable(_)));
    }

    #[test]
    fn the_lock_file_is_not_the_database() {
        assert_ne!(LOCK_FILE_NAME, crate::sqlite_store::DB_FILE_NAME);
        let dir = TempDir::new().unwrap();
        let _held = claim(dir.path());
        // The database opens normally next to a held lock.
        crate::sqlite_store::SqliteStore::open(&dir.path().join(crate::sqlite_store::DB_FILE_NAME))
            .unwrap();
    }
}
