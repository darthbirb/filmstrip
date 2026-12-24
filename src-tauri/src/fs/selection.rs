//! A selection's delete on the queue, to the Recycle Bin or permanent: one file to a turn of the
//! disk, and only the files it was asked about. DECISIONS.md "Background work".

use std::collections::HashMap;

use rusqlite::Connection;

use crate::db::items::{self, Known, Standing};
use crate::error::{Reason, Result};
use crate::fs::directories::{self, Drives, Homes};
use crate::fs::paste::Halt;
use crate::fs::relocate;
use crate::fs::stayed::{self, Stayed};

/// The files a delete was asked about, as its job recorded them.
#[derive(Debug, Clone, Copy)]
pub struct Selection<'a> {
    pub item_ids: &'a [i64],
    /// How the index had each.
    pub known: &'a HashMap<i64, Known>,
    /// The drives they were on.
    pub on: &'a Drives,
    /// The directory each was in.
    pub homes: Option<&'a Homes>,
    /// Left on the queue by a launch before, so one not as it was, or not where it was, stays.
    pub relaunched: bool,
    /// How many of them runs before this one went over.
    pub tried: u32,
}

/// What came of a live file's turn, when it did not stay.
pub(super) enum Took {
    Went,
    /// No longer there, so nothing was deleted for it.
    Gone,
    /// Sent by a run before this one, and put back since.
    PutBack,
}

/// What one run did with a selection, and what stopped it before the end: its control, or why it
/// could not go on.
#[derive(Debug, Default)]
pub struct Ran {
    pub went: u32,
    pub refused: Vec<Stayed>,
    /// Files no longer in the library when their turn came.
    pub gone: u32,
    /// How many of the files every run so far has gone over.
    pub tried: u32,
    pub halted: Option<Halt>,
    pub stopped: Option<Reason>,
}

impl Selection<'_> {
    /// Hands `take` each live file, one to a turn of the disk, from the first `tried` has not gone
    /// over, until `control` or an unreadable index stops it. A row of another uuid is another
    /// file's, given the id of one gone, and never handed over.
    pub(super) fn go_over(
        &self,
        conn: &Connection,
        control: &impl relocate::Control,
        take: impl Fn(i64) -> Result<Took>,
    ) -> Ran {
        let whole = u32::try_from(self.item_ids.len()).unwrap_or(u32::MAX);
        let mut ran = Ran {
            tried: self.tried.min(whole),
            ..Ran::default()
        };
        control.progress(ran.tried, whole);
        for &item_id in &self.item_ids[ran.tried as usize..] {
            if let Some(halt) = control.halt() {
                ran.halted = Some(halt);
                break;
            }
            let _turn = super::turn();
            let uuid = self.known.get(&item_id).map(|known| &*known.uuid);
            match items::standing(conn, item_id, uuid) {
                Ok(Standing::Live(_)) => match take(item_id) {
                    Ok(Took::Went) => ran.went += 1,
                    Ok(Took::Gone) => ran.gone += 1,
                    Ok(Took::PutBack) => {}
                    Err(err) => match stayed::file(conn, item_id, &err) {
                        Ok(row) => ran.refused.push(row),
                        Err(unread) => eprintln!("delete: item {item_id} stays: {err}; {unread}"),
                    },
                },
                Ok(Standing::Gone) => ran.gone += 1,
                Ok(Standing::Trashed) => {}
                Err(err) => {
                    ran.stopped = Some(Reason::of(&err));
                    break;
                }
            }
            ran.tried += 1;
            control.progress(ran.tried, whole);
        }
        ran
    }

    /// Once a launch has passed, refuses a file not in the directory it was in, and says how it is
    /// to read on disk; in one session nothing of either is compared.
    pub(super) fn since(&self, conn: &Connection, item_id: i64) -> Result<Option<&Known>> {
        if !self.relaunched {
            return Ok(None);
        }
        directories::refuse_elsewhere(conn, item_id, self.on, |dir| {
            self.homes.is_some_and(|homes| homes.had(item_id, dir))
        })?;
        Ok(self.known.get(&item_id))
    }
}
