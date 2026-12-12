use std::path::Path;

use rusqlite::Connection;
use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::{AppState, run};
use crate::db::folders;
use crate::db::keys;
use crate::db::sources;
use crate::error::Result;

/// A folder or a source marked a favourite place, or not.
#[tauri::command]
pub async fn set_folder_favorite(
    state: State<'_, AppState>,
    folder_id: i64,
    favorite: bool,
) -> Result<()> {
    run(&state, move |conn| {
        folders::set_favorite(conn, folder_id, favorite)
    })
    .await
}

/// A favourite place as navigation's group shows it: the way down to it, the files directly in
/// it, and whether its source can be read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FavouritePlace {
    pub folder_id: i64,
    pub source_id: i64,
    /// From the source's own folder, by the source's title, down to the place.
    pub path: Vec<folders::Crumb>,
    pub item_count: i64,
    /// Every live file at or below it.
    pub all_count: i64,
    pub reachable: bool,
}

#[tauri::command]
pub async fn favourite_places(state: State<'_, AppState>) -> Result<Vec<FavouritePlace>> {
    run(&state, favourites).await
}

/// Every live favourite place, in name order.
pub fn favourites(conn: &Connection) -> Result<Vec<FavouritePlace>> {
    let mut places = folders::favourites(conn)?
        .into_iter()
        .map(|(folder_id, item_count)| {
            let source_id = folders::location(conn, folder_id)?.source_id;
            let reachable = sources::get(conn, source_id)?
                .is_some_and(|source| Path::new(&source.root).is_dir());
            Ok(FavouritePlace {
                folder_id,
                source_id,
                path: folders::ancestry(conn, folder_id)?,
                item_count,
                all_count: folders::subtree_count(conn, folder_id)?,
                reachable,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    places.sort_by_cached_key(|place| {
        place
            .path
            .last()
            .map(|crumb| crumb.title.to_lowercase())
            .unwrap_or_default()
    });
    Ok(places)
}

/// A digit bound to a folder, as navigation, Settings and a press read it: the way down to the
/// folder, the files directly in it, and whether it is gone or its source is away.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DestinationKey {
    /// One digit, `0` to `9`.
    pub key: String,
    pub folder_id: i64,
    pub source_id: i64,
    /// From the source's own folder, by the source's title, down to the folder, gone or not.
    pub path: Vec<folders::Crumb>,
    pub item_count: i64,
    /// Every live file at or below it.
    pub all_count: i64,
    /// Retired by a delete or a walk; the key stays, since an undo can bring the folder back.
    pub gone: bool,
    pub reachable: bool,
}

#[tauri::command]
pub async fn destination_keys(state: State<'_, AppState>) -> Result<Vec<DestinationKey>> {
    run(&state, destination_key_list).await
}

/// Binds a key, taking it from any folder that held it; not journalled, as a favourite is not.
#[tauri::command]
pub async fn set_destination_key(
    state: State<'_, AppState>,
    key: String,
    folder_id: i64,
) -> Result<()> {
    run(&state, move |conn| keys::set(conn, &key, folder_id)).await
}

#[tauri::command]
pub async fn remove_destination_key(state: State<'_, AppState>, key: String) -> Result<()> {
    run(&state, move |conn| keys::remove(conn, &key)).await
}

/// Every bound key, 1 to 9 and then 0.
pub fn destination_key_list(conn: &Connection) -> Result<Vec<DestinationKey>> {
    keys::list(conn)?
        .into_iter()
        .map(|binding| {
            let source_id = folders::location(conn, binding.folder_id)?.source_id;
            let reachable = sources::get(conn, source_id)?
                .is_some_and(|source| Path::new(&source.root).is_dir());
            Ok(DestinationKey {
                key: binding.key,
                folder_id: binding.folder_id,
                source_id,
                path: folders::ancestry(conn, binding.folder_id)?,
                item_count: binding.item_count,
                all_count: folders::subtree_count(conn, binding.folder_id)?,
                gone: binding.gone,
                reachable,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::sources::source_summaries;
    use crate::commands::tests::{app_dir, register};
    use crate::db::journal;
    use crate::fs::folders::{self as fs_folders, Contents};
    use crate::fs::undo;
    use crate::fs::walk;
    use crate::testing::{conn, scratch};

    #[test]
    fn favourite_places_list_by_name_and_a_deleted_one_leaves_until_its_undo() {
        let base = scratch("commands", "favourites");
        let app = app_dir(&base);
        let library = base.join("Pictures");
        std::fs::create_dir_all(library.join("Trips/Lisbon")).unwrap();
        std::fs::create_dir_all(library.join("Trips/Cairo")).unwrap();
        std::fs::write(library.join("Trips/Cairo/pyramid.jpg"), "p").unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let trips = folders::child_id(&conn, summary.root_folder_id, "Trips")
            .unwrap()
            .unwrap();
        let cairo = folders::child_id(&conn, trips, "Cairo").unwrap().unwrap();
        let lisbon = folders::child_id(&conn, trips, "Lisbon").unwrap().unwrap();
        folders::set_favorite(&conn, lisbon, true).unwrap();
        folders::set_favorite(&conn, cairo, true).unwrap();
        folders::set_favorite(&conn, summary.root_folder_id, true).unwrap();

        let titles = |places: &[FavouritePlace]| -> Vec<String> {
            places
                .iter()
                .map(|place| place.path.last().unwrap().title.clone())
                .collect()
        };
        let listed = favourites(&conn).unwrap();
        assert_eq!(titles(&listed), ["Cairo", "Lisbon", "Pictures"]);
        assert_eq!(listed[0].item_count, 1);
        assert_eq!(
            (listed[2].item_count, listed[2].all_count),
            (0, summary.item_count),
            "a source's own folder holds nothing itself and its whole tree below"
        );
        assert!(listed[0].reachable);
        let [source] = source_summaries(&conn).unwrap().try_into().unwrap();
        assert!(source.favorite);
        assert!(folders::children(&conn, trips).unwrap()[0].favorite);

        let batch = journal::new_batch();
        fs_folders::delete(&conn, lisbon, None, &batch).unwrap();
        assert_eq!(titles(&favourites(&conn).unwrap()), ["Cairo", "Pictures"]);
        undo::undo_batch(&conn, &batch).unwrap();
        assert_eq!(
            titles(&favourites(&conn).unwrap()),
            ["Cairo", "Lisbon", "Pictures"]
        );
    }

    #[test]
    fn a_key_follows_its_folder_through_a_move_goes_with_a_delete_and_comes_back_with_its_undo() {
        let base = scratch("commands", "destination-keys");
        let app = app_dir(&base);
        let library = base.join("Pictures");
        std::fs::create_dir_all(library.join("Trips/Lisbon")).unwrap();
        std::fs::create_dir_all(library.join("People")).unwrap();
        std::fs::write(library.join("Trips/Lisbon/tram.jpg"), "t").unwrap();
        let conn = conn();
        register(&conn, &library, &app).unwrap();
        walk::reconcile(&conn).unwrap();
        let [summary] = source_summaries(&conn).unwrap().try_into().unwrap();
        let root = summary.root_folder_id;
        let trips = folders::child_id(&conn, root, "Trips").unwrap().unwrap();
        let people = folders::child_id(&conn, root, "People").unwrap().unwrap();
        let lisbon = folders::child_id(&conn, trips, "Lisbon").unwrap().unwrap();
        keys::set(&conn, "1", lisbon).unwrap();

        let titles = |conn: &Connection| -> Vec<String> {
            let [key] = destination_key_list(conn).unwrap().try_into().unwrap();
            key.path.iter().map(|crumb| crumb.title.clone()).collect()
        };
        assert_eq!(titles(&conn), ["Pictures", "Trips", "Lisbon"]);
        let [key] = destination_key_list(&conn).unwrap().try_into().unwrap();
        assert_eq!((key.item_count, key.gone, key.reachable), (1, false, true));
        keys::set(&conn, "2", trips).unwrap();
        let [_, trips_key] = destination_key_list(&conn).unwrap().try_into().unwrap();
        assert_eq!((trips_key.item_count, trips_key.all_count), (0, 1));
        keys::remove(&conn, "2").unwrap();

        fs_folders::move_into(&conn, lisbon, people, &journal::new_batch()).unwrap();
        assert_eq!(
            titles(&conn),
            ["Pictures", "People", "Lisbon"],
            "the key names the folder"
        );

        let batch = journal::new_batch();
        fs_folders::delete(&conn, lisbon, Some(Contents::Trash), &batch).unwrap();
        let [gone] = destination_key_list(&conn).unwrap().try_into().unwrap();
        assert!(gone.gone, "kept, and marked gone");
        undo::undo_batch(&conn, &batch).unwrap();
        let [back] = destination_key_list(&conn).unwrap().try_into().unwrap();
        assert!(
            !back.gone,
            "the undo brought the folder back, and its key works again"
        );

        sources::remove(&conn, summary.source.id).unwrap();
        assert!(destination_key_list(&conn).unwrap().is_empty());
    }
}
