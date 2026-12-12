use rusqlite::Connection;
use tauri::State;

use super::{AppState, described, run};
use crate::db::in_transaction;
use crate::db::journal;
use crate::db::tags::{self, EffectiveTag};
use crate::db::vocabulary::{self, KeyClashFor, Vocabulary};
use crate::error::Result;
use crate::fs::acts::Batch;

/// The tags the library has that begin with what is being typed in a tag field.
#[tauri::command]
pub async fn tag_offers(state: State<'_, AppState>, typed: String) -> Result<Vec<tags::TagOffer>> {
    run(&state, move |conn| tags::tag_offers(conn, &typed)).await
}

/// Every file below the folder takes the tag too, in the same transaction.
#[tauri::command]
pub async fn add_folder_tag(
    state: State<'_, AppState>,
    folder_id: i64,
    value: String,
) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| tags::add_folder_tag(tx, folder_id, &value))
    })
    .await
}

#[tauri::command]
pub async fn remove_folder_tag(
    state: State<'_, AppState>,
    folder_id: i64,
    tag_id: i64,
) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| tags::remove_folder_tag(tx, folder_id, tag_id))
    })
    .await
}

/// The keys labels already use, for the key half of a label being added.
#[tauri::command]
pub async fn label_key_offers(
    state: State<'_, AppState>,
    typed: String,
) -> Result<Vec<tags::LabelOffer>> {
    run(&state, move |conn| tags::label_key_offers(conn, &typed)).await
}

/// The values a key already has, for the value half.
#[tauri::command]
pub async fn label_value_offers(
    state: State<'_, AppState>,
    key: String,
    typed: String,
) -> Result<Vec<tags::LabelOffer>> {
    run(&state, move |conn| {
        tags::label_value_offers(conn, &key, &typed)
    })
    .await
}

/// A label, or a new value for the key the folder has; everything below takes it too.
#[tauri::command]
pub async fn set_folder_label(
    state: State<'_, AppState>,
    folder_id: i64,
    key: String,
    value: String,
) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| {
            tags::set_folder_label(tx, folder_id, &key, &value)
        })
    })
    .await
}

#[tauri::command]
pub async fn item_tags(state: State<'_, AppState>, item_id: i64) -> Result<Vec<EffectiveTag>> {
    run(&state, move |conn| tags::item_effective_tags(conn, item_id)).await
}

/// A file takes a tag of its own, never a label; only the index changes, so its drive may be away.
#[tauri::command]
pub async fn add_item_tag(state: State<'_, AppState>, item_id: i64, value: String) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| tags::add_item_tag(tx, item_id, &value))
    })
    .await
}

/// Takes one of a file's own tags off; what it inherits stays with the folder that holds it.
#[tauri::command]
pub async fn remove_item_tag(state: State<'_, AppState>, item_id: i64, tag_id: i64) -> Result<()> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| tags::remove_item_tag(tx, item_id, tag_id))
    })
    .await
}

/// What a set of files carries, and whose each tag is, in one read however many are checked.
#[tauri::command]
pub async fn selection_tag_coverage(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
) -> Result<tags::Coverage> {
    run(&state, move |conn| {
        tags::selection_tag_coverage(conn, &item_ids)
    })
    .await
}

/// A tag for every file in a set that lacks it, as one batch; nothing when they all carry it.
#[tauri::command]
pub async fn add_items_tag(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
    value: String,
) -> Result<Option<Batch>> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| {
            let batch_id = journal::new_batch();
            let added = tags::add_items_tag(tx, &item_ids, &value, &batch_id)?;
            described(tx, added > 0, &batch_id)
        })
    })
    .await
}

/// A tag off every file in a set that holds it as its own, as one batch; what a folder gives stays.
#[tauri::command]
pub async fn remove_items_tag(
    state: State<'_, AppState>,
    item_ids: Vec<i64>,
    tag_id: i64,
) -> Result<Option<Batch>> {
    run(&state, move |conn| {
        in_transaction(conn, |tx| {
            let batch_id = journal::new_batch();
            let taken = tags::remove_items_tag(tx, &item_ids, tag_id, &batch_id)?;
            described(tx, taken > 0, &batch_id)
        })
    })
    .await
}

/// Every tag and label key in the library, with what carries each, for the tags screen.
#[tauri::command]
pub async fn list_tags(state: State<'_, AppState>) -> Result<Vocabulary> {
    run(&state, vocabulary::list_tags).await
}

/// One act on the vocabulary as one batch; nothing when it changed nothing.
async fn retag(
    state: &AppState,
    act: impl FnOnce(&Connection, &str) -> Result<bool> + Send + 'static,
) -> Result<Option<Batch>> {
    run(state, move |conn| {
        in_transaction(conn, |tx| {
            let batch_id = journal::new_batch();
            let changed = act(tx, &batch_id)?;
            described(tx, changed, &batch_id)
        })
    })
    .await
}

/// A tag renamed everywhere at once; refused onto one that exists, which `merge_tags` does.
#[tauri::command]
pub async fn rename_tag(
    state: State<'_, AppState>,
    tag_id: i64,
    value: String,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::rename_tag(conn, tag_id, &value, batch)
    })
    .await
}

#[tauri::command]
pub async fn merge_tags(
    state: State<'_, AppState>,
    from_id: i64,
    into_id: i64,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::merge_tags(conn, from_id, into_id, batch)
    })
    .await
}

#[tauri::command]
pub async fn delete_tag(state: State<'_, AppState>, tag_id: i64) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::delete_tag(conn, tag_id, batch)
    })
    .await
}

/// Every other key one cannot merge into, and why, for the field to refuse it.
#[tauri::command]
pub async fn label_key_clashes(
    state: State<'_, AppState>,
    key: String,
) -> Result<Vec<KeyClashFor>> {
    run(&state, move |conn| vocabulary::key_clashes(conn, &key)).await
}

#[tauri::command]
pub async fn rename_label_key(
    state: State<'_, AppState>,
    key: String,
    to: String,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::rename_key(conn, &key, &to, batch)
    })
    .await
}

#[tauri::command]
pub async fn merge_label_keys(
    state: State<'_, AppState>,
    key: String,
    into: String,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::merge_keys(conn, &key, &into, batch)
    })
    .await
}

#[tauri::command]
pub async fn delete_label_key(state: State<'_, AppState>, key: String) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::delete_key(conn, &key, batch)
    })
    .await
}

#[tauri::command]
pub async fn rename_label_value(
    state: State<'_, AppState>,
    tag_id: i64,
    value: String,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::rename_value(conn, tag_id, &value, batch)
    })
    .await
}

#[tauri::command]
pub async fn merge_label_values(
    state: State<'_, AppState>,
    from_id: i64,
    into_id: i64,
) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::merge_values(conn, from_id, into_id, batch)
    })
    .await
}

#[tauri::command]
pub async fn delete_label_value(state: State<'_, AppState>, tag_id: i64) -> Result<Option<Batch>> {
    retag(&state, move |conn, batch| {
        vocabulary::delete_value(conn, tag_id, batch)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::sources::source_summaries;
    use crate::commands::tests::{app_dir, register};
    use crate::db::items;
    use crate::fs::undo;
    use crate::fs::walk;
    use crate::testing::{conn, scratch};

    #[test]
    fn a_file_on_an_unplugged_source_still_takes_and_loses_a_tag() {
        let base = scratch("commands", "unplugged-tags");
        let app = app_dir(&base);
        let drive = base.join("drive");
        std::fs::create_dir_all(&drive).unwrap();
        std::fs::write(drive.join("a.jpg"), "a").unwrap();
        let conn = conn();
        register(&conn, &drive, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let [file] = items::in_folder(&conn, summary.root_folder_id)
            .unwrap()
            .try_into()
            .unwrap();
        std::fs::remove_dir_all(&drive).unwrap();
        walk::reconcile(&conn).unwrap();

        let own = |conn: &Connection| -> Vec<String> {
            tags::item_effective_tags(conn, file.id)
                .unwrap()
                .into_iter()
                .filter(|tag| tag.from.is_none())
                .map(|tag| tag.value)
                .collect()
        };
        in_transaction(&conn, |tx| tags::add_item_tag(tx, file.id, "Dawn")).unwrap();
        assert_eq!(own(&conn), ["dawn"]);
        let dawn = tags::get_or_create_tag(&conn, None, "dawn").unwrap();
        in_transaction(&conn, |tx| tags::remove_item_tag(tx, file.id, dawn)).unwrap();
        assert_eq!(own(&conn), [] as [String; 0]);
    }

    #[test]
    fn a_set_on_an_unplugged_source_still_takes_a_tag_and_gives_it_back_on_undo() {
        let base = scratch("commands", "unplugged-set-tags");
        let app = app_dir(&base);
        let drive = base.join("drive");
        std::fs::create_dir_all(&drive).unwrap();
        std::fs::write(drive.join("a.jpg"), "a").unwrap();
        std::fs::write(drive.join("b.jpg"), "b").unwrap();
        let conn = conn();
        register(&conn, &drive, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let ids: Vec<i64> = items::in_folder(&conn, summary.root_folder_id)
            .unwrap()
            .into_iter()
            .map(|row| row.id)
            .collect();
        std::fs::remove_dir_all(&drive).unwrap();
        walk::reconcile(&conn).unwrap();

        let batch = journal::new_batch();
        let added = in_transaction(&conn, |tx| tags::add_items_tag(tx, &ids, "Dawn", &batch));
        assert_eq!(added.unwrap(), 2);
        let coverage = tags::selection_tag_coverage(&conn, &ids).unwrap();
        assert_eq!(coverage.own.first().map(|tag| tag.files), Some(2));
        undo::undo_batch(&conn, &batch).unwrap();
        let coverage = tags::selection_tag_coverage(&conn, &ids).unwrap();
        assert!(coverage.own.is_empty(), "{:?}", coverage.own);
    }
}
