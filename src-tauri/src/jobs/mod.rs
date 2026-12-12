//! The background queue: worker threads, each with its own connection, working through the job
//! table so the window never waits on a walk or a thumbnail. DECISIONS.md "Background work".

mod enqueue;
pub mod kinds;
mod lines;
mod queue;
pub mod worker;

pub use enqueue::{
    abandon_exports, enqueue_copy, enqueue_delete_folder, enqueue_empty, enqueue_export,
    enqueue_folder_walk, enqueue_for_good, enqueue_index, enqueue_index_again, enqueue_move_items,
    enqueue_redo, enqueue_scrub, enqueue_thumb, enqueue_trash, enqueue_undo, forget_asked,
};
pub use lines::{
    COPIED_EVENT, Copied, Copying, DELETED_EVENT, DeleteKind, Deleted, Deleting, EXPORTED_EVENT,
    Exported, Exporting, MOVED_EVENT, Moved, Moving, PROGRESS_EVENT, Phase, Progress, REDONE_EVENT,
    Redid, UNDONE_EVENT, Undid,
};
pub use queue::{
    Announce, AnnounceDelete, AnnounceExport, AnnounceMove, AnnounceRedo, AnnounceUndo, Hold,
    JobQueue, QueueInner, Report, named,
};

#[cfg(test)]
mod tests;
