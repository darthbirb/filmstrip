//! Directories told apart by their identity on disk, which one keeps through a rename or a move on
//! its drive and a copy of it never has. DECISIONS.md "Background work".

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::fs::recycle;

/// The directories a delete was asked about, for it to know another put in one's place.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Directories(HashSet<String>);

impl Directories {
    /// `dir` and each directory below it as they are now, but for any that cannot be read.
    pub fn under(dir: &Path) -> Directories {
        Directories(
            at_or_below(dir)
                .filter_map(|at| recycle::dir_at(&at))
                .collect(),
        )
    }

    /// Whether the directory now at `dir` is one of these; never one that cannot be read.
    pub fn have(&self, dir: &Path) -> bool {
        recycle::dir_at(dir).is_some_and(|itself| self.0.contains(&itself))
    }

    /// Each directory at or below `dir` that is not one of these, parents first.
    pub fn others_under(&self, dir: &Path) -> Vec<PathBuf> {
        at_or_below(dir).filter(|at| !self.have(at)).collect()
    }
}

fn at_or_below(dir: &Path) -> impl Iterator<Item = PathBuf> {
    walkdir::WalkDir::new(dir)
        .sort_by_file_name()
        .into_iter()
        .flatten()
        .filter(|entry| entry.file_type().is_dir())
        .map(walkdir::DirEntry::into_path)
}
