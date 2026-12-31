import { expect, test } from "vitest";

import fixture from "../../../tests/fixtures/reason-sentences.json?raw";
import type { Act } from "../../ipc/bindings/Act";
import type { DeleteReport } from "../../ipc/bindings/DeleteReport";
import type { Reason } from "../../ipc/bindings/Reason";
import type { Stayed } from "../../ipc/bindings/Stayed";
import type { UndoReport } from "../../ipc/bindings/UndoReport";
import {
  actLine,
  binRefusedDetail,
  binRefusedLine,
  copiedBannerLine,
  copiedFailed,
  copyCancelledLine,
  deletedBannerLine,
  deletePartLine,
  favouriteFailed,
  folderCancelledLine,
  folderDeletedLine,
  folderKeptBanner,
  folderKeptLine,
  folderNoBinDetail,
  folderStayedBanner,
  folderStayedLine,
  forGoodKeptLine,
  forGoodLine,
  forGoodPartLine,
  holdsLine,
  keptItsFolder,
  leftOutBannerLine,
  letGo,
  makesLine,
  movedBannerLine,
  movedFailed,
  moveStoppedLine,
  nameOrCount,
  noBinDetail,
  noBinHead,
  notMade,
  notRemade,
  pathsFailed,
  reasonSentence,
  reasonText,
  redoBannerLine,
  redoCancelledLine,
  redoFailedLine,
  redoStoppedLine,
  refusedName,
  restoredBannerLine,
  restoredFailed,
  shownFailed,
  stayedGroups,
  stayedInside,
  undoBannerLine,
  undoCancelledLine,
  undoFailedLine,
  undoneLine,
  whyFailed,
} from "./lines";

const batch = (act: Act, files = 0, folders = 0) => ({ batchId: "b", act, files, folders });
const undone = (act: Act, files: number, filesBack = files, stayed: Stayed[] = []): UndoReport => ({
  batch: batch(act, files),
  filesBack,
  foldersBack: 0,
  stayed,
  stopped: false,
});

const MOVE: Act = { kind: "move", from: "Trips", to: "Cairo", one: null };
const DELETE: Act = { kind: "delete", from: "Cairo", one: null };
const RENAME: Act = { kind: "renameFolder", from: "Lisbon", to: "Lisboa" };
const CREATE: Act = { kind: "createFolder", name: "Egypt", parent: "Trips" };
const MOVED_FOLDER: Act = { kind: "moveFolder", name: "Lisbon", from: "Trips", to: "Archive" };
const INTO_INBOX: Act = { kind: "deleteFolder", name: "Lisbon", parent: "Trips", into: "Inbox" };
const TO_TRASH: Act = { kind: "deleteFolder", name: "Lisbon", parent: "Trips", into: null };
const EMPTY: Act = { kind: "deleteFolder", name: "Egypt", parent: "Trips", into: null };
/** A file that stayed in `place`, for `reason`. */
const inFolder = (place: string, reason: Reason = { kind: "inUse" }): Stayed => ({
  kind: "file",
  id: 1,
  name: "a.jpg",
  at: { kind: "folder", folderId: place.length, path: ["Pictures", place] },
  reason,
});
const inTrash: Stayed = { ...inFolder("Trips"), at: { kind: "trash" } };
const emptied: Stayed = {
  ...inTrash,
  at: { kind: "recycleBin" },
  reason: { kind: "goneFromBin", name: "a.jpg", place: "Trips" },
};
const ADD_TAG: Act = { kind: "addTag", tag: "upper east side" };
const REMOVE_TAG: Act = { kind: "removeTag", tag: "felucca" };

test("each act has its line, and another after undoing it", () => {
  const rows: [Act, number, string, string][] = [
    [MOVE, 3, "Moved 3 files to Cairo.", "3 files are back in Trips."],
    [DELETE, 5, "Moved 5 files to the Recycle Bin.", "5 files are back in Cairo."],
    [RENAME, 0, "Renamed Lisbon to Lisboa.", "Lisboa is Lisbon again."],
    [CREATE, 0, "Created Egypt in Trips.", "Egypt is gone from Trips."],
    [
      INTO_INBOX,
      214,
      "Deleted Lisbon. Its 214 files are in Inbox.",
      "Lisbon and its 214 files are back in Trips.",
    ],
    [MOVED_FOLDER, 0, "Moved Lisbon to Archive.", "Lisbon is back in Trips."],
    [
      TO_TRASH,
      214,
      "Deleted Lisbon and its 214 files.",
      "Lisbon and its 214 files are back in Trips.",
    ],
    [EMPTY, 0, "Deleted Egypt.", "Egypt is back in Trips."],
    [ADD_TAG, 5, "Added upper east side to 5 files.", "Removed upper east side from 5 files."],
    [REMOVE_TAG, 3120, "Removed felucca from 3,120 files.", "felucca is back on 3,120 files."],
  ];
  for (const [act, files, after, back] of rows) {
    expect(actLine(batch(act, files))).toBe(after);
    expect(undoneLine(undone(act, files))).toBe(back);
  }
});

/** A folder made in Trips and `filled`, as one act. */
const khan = (filled: Act): Act => ({ kind: "fillFolder", name: "Khan", parent: "Trips", filled });
const FROM_CAIRO: Act = { kind: "move", from: "Cairo", to: "Khan", one: null };
const NILE: Act = { ...FROM_CAIRO, one: "nile.jpg" };
const LISBON: Act = { kind: "moveFolder", name: "Lisbon", from: "Pictures", to: "Khan" };
const RESTORED: Act = { kind: "restore", to: "Khan", one: null };
/** The folder made, still there with something else in it or for `reason`. */
const khanStayed = (reason: Reason = { kind: "holds", name: "theirs.jpg", more: 0 }): Stayed => ({
  ...inFolder("Trips", reason),
  kind: "folder",
  name: "Khan",
});

test("a folder made for what was sent to it is one line with it, and one after the undo", () => {
  const rows: [Act, number, string, string][] = [
    [FROM_CAIRO, 3, "moved 3 files to it.", "3 files are back in Cairo."],
    [NILE, 1, "moved nile.jpg to it.", "nile.jpg is back in Cairo."],
    [LISBON, 41, "moved Lisbon to it.", "Lisbon is back in Pictures."],
    [RESTORED, 3, "restored 3 files to it.", "3 files are back in the Trash."],
    [
      { ...RESTORED, one: "nile.jpg" },
      1,
      "restored nile.jpg to it.",
      "nile.jpg is back in the Trash.",
    ],
  ];
  for (const [filled, files, after, back] of rows) {
    expect(actLine(batch(khan(filled), files))).toBe(`Created Khan in Trips and ${after}`);
    expect(undoneLine(undone(khan(filled), files))).toBe(`${back} Khan is gone from Trips.`);
  }
});

test("a folder only some could follow into says how many did, and what is true of the rest", () => {
  const act = khan(FROM_CAIRO);
  const cairo = inFolder("Cairo");
  const gone = inFolder("Cairo", { kind: "notOnDisk", name: "a.jpg" });
  const rows: [Act, number, Stayed[], string][] = [
    [act, 2, [cairo], "moved 2 of 3 files to it. 1 stayed in Cairo."],
    [act, 1, [cairo, cairo], "moved 1 of 3 files to it. 2 stayed in Cairo."],
    [act, 2, [gone], "moved 2 of 3 files to it. 1 was not moved."],
    [act, 1, [cairo, gone], "moved 1 of 3 files to it. 2 were not moved."],
    [khan(RESTORED), 2, [inTrash], "restored 2 of 3 files to it. 1 stayed in the Trash."],
    [khan(RESTORED), 1, [emptied, emptied], "restored 1 of 3 files to it. 2 were not restored."],
  ];
  for (const [filled, went, stayed, line] of rows) {
    expect(actLine(batch(filled, went), stayed)).toBe(`Created Khan in Trips and ${line}`);
  }
  expect(moveStoppedLine(batch(khan(NILE), 1), 3, "Khan")).toBe(
    "Created Khan in Trips and moved 1 of 3 files to it.",
  );
  const alone: Act = { kind: "createFolder", name: "Khan", parent: "Trips" };
  expect(moveStoppedLine(batch(alone), 3, "Khan")).toBe("Created Khan in Trips.");
});

test("an undo that leaves the folder says why where something else is in it, and lists the rest", () => {
  const act = khan(FROM_CAIRO);
  const theirs = undone(act, 3, 3, [khanStayed()]);
  expect(keptItsFolder(theirs)).toBe(true);
  expect(undoneLine(theirs)).toBe(
    "3 files are back in Cairo. Khan is not empty, so it stayed in Trips.",
  );

  const held = undone(act, 3, 3, [khanStayed({ kind: "inUse" })]);
  expect(keptItsFolder(held), "an undo can try again").toBe(false);
  expect(undoBannerLine(held)).toBe("3 files are back in Cairo. Khan is still in Trips");

  const both = undone(act, 3, 2, [inFolder("Khan"), khanStayed()]);
  expect(keptItsFolder(both)).toBe(false);
  expect(undoBannerLine(both)).toBe(undoBannerLine(undone(FROM_CAIRO, 3, 2, [inFolder("Khan")])));
  expect(undoCancelledLine(undone(act, 3, 1))).toBe("1 of 3 files is back in Cairo.");
});

test("a redo that cannot make the folder says it is not back, and one done in part what went", () => {
  const act = khan(FROM_CAIRO);
  const taken: Reason = { kind: "nameTaken", place: "Trips", name: "Khan", folder: true };
  const refused = undone(act, 3, 0, [khanStayed(taken)]);
  expect(notRemade(refused)).toBe(true);
  expect(redoBannerLine(refused)).toBe("Khan could not come back to Trips");

  const part = undone(act, 3, 2, [inFolder("Cairo")]);
  expect(notRemade(part)).toBe(false);
  expect(redoBannerLine(part)).toBe("2 of 3 files moved to Khan");
  expect(redoCancelledLine(undone(act, 3, 2))).toBe(
    "Created Khan in Trips and moved 2 of 3 files to it.",
  );
  expect(redoStoppedLine(undone(act, 3, 2))).toBe(
    "Created Khan in Trips and moved 2 of 3 files to it. A newer act stopped the redo.",
  );
});

test("the line under a new folder's name says what Enter does with it", () => {
  expect(makesLine({ moving: 3 })).toBe("Enter makes it and moves 3 files in.");
  expect(makesLine({ moving: 1 })).toBe("Enter makes it and moves 1 file in.");
  expect(makesLine({ folder: "Lisbon" })).toBe("Enter makes it and moves Lisbon in.");
  expect(makesLine({ restoring: 3 })).toBe("Enter makes it and restores 3 files to it.");
  expect(makesLine({ key: "3" })).toBe("Enter makes it and gives it key\u00a03.");
});

test("a folder that was not made says what is wrong with its name, or why it could not be", () => {
  const refused = (reason: Reason) => notMade("Khan", "Trips", { kind: "refused", reason });
  expect(refused({ kind: "nameTaken", place: "Trips", name: "khan", folder: true })).toBe(
    "Trips already has a folder named khan.",
  );
  expect(refused({ kind: "forbiddenCharacter", character: ":" })).toBe(
    "A name cannot contain “:”.",
  );
  expect(refused({ kind: "reservedName", name: "NUL.txt" })).toBe(
    "Windows keeps the name NUL.txt for itself.",
  );
  expect(refused({ kind: "nameTooLong" })).toBe("That name is too long.");
  expect(refused({ kind: "offline", source: "Archive" })).toBe(
    "Could not create Khan in Trips. Archive is offline.",
  );
  expect(notMade("Khan", "Trips", { kind: "io", reason: { kind: "permissionDenied" } })).toBe(
    "Could not create Khan in Trips. Windows refused access.",
  );
  expect(notMade("Khan", "Trips", new Error("?"))).toBe(
    "Could not create Khan in Trips. Something went wrong.",
  );
});

test("a cancelled undo on the queue counts what came back against its act", () => {
  expect(undoCancelledLine(undone(MOVE, 3, 1))).toBe("1 of 3 files is back in Trips.");
  const scattered: Act = { ...MOVE, from: null };
  expect(undoCancelledLine(undone(scattered, 3, 2))).toBe("2 of 3 files are back where they were.");
  expect(undoCancelledLine(undone(INTO_INBOX, 3, 2))).toBe(
    "Lisbon and 2 of its 3 files are back in Trips.",
  );
  expect(undoCancelledLine(undone(INTO_INBOX, 3, 0)), "the folder came back first").toBe(
    "Lisbon is back in Trips.",
  );
});

test("a cancelled redo on the queue counts what went again against what the redo held", () => {
  expect(redoCancelledLine(undone(MOVE, 3, 1))).toBe("Moved 1 of 3 files to Cairo.");
  expect(redoCancelledLine(undone(INTO_INBOX, 3, 2))).toBe(
    "Redid part of “Deleted Lisbon. Its 3 files are in Inbox”.",
  );
});

test("an act that finished in part says so, and one file is named rather than counted", () => {
  const trips = inFolder("Trips");
  expect(actLine(batch(MOVE, 3), [trips, trips])).toBe(
    "Moved 3 of 5 files to Cairo. 2 stayed in Trips.",
  );
  expect(actLine(batch(MOVE, 3), [trips])).toBe("Moved 3 of 4 files to Cairo. 1 stayed in Trips.");
  expect(actLine(batch(DELETE, 3), [trips, trips])).toBe(
    "Moved 3 of 5 files to the Recycle Bin. 2 stayed in Trips.",
  );
  const one: Act = { kind: "move", from: "Trips", to: "Cairo", one: "pyramid.jpg" };
  expect(actLine(batch(one, 1))).toBe("Moved pyramid.jpg to Cairo.");
  expect(undoneLine(undone(one, 1))).toBe("pyramid.jpg is back in Trips.");
  const scattered: Act = { kind: "move", from: null, to: "Cairo", one: null };
  expect(undoneLine(undone(scattered, 4))).toBe("4 files are back where they were.");
});

test("files left in several places stayed where they were, and one at a source's top is in the source", () => {
  const [trips, lisbon] = [inFolder("Trips"), inFolder("Lisbon")];
  expect(actLine(batch(MOVE, 1204), [trips, lisbon])).toBe(
    "Moved 1,204 of 1,206 files to Cairo. 2 stayed where they were.",
  );
  const [day, other] = [4, 6].map(
    (folderId): Stayed => ({ ...trips, at: { kind: "folder", folderId, path: ["A", "Day 1"] } }),
  ) as [Stayed, Stayed];
  expect(actLine(batch(MOVE, 3), [day, day])).toBe(
    "Moved 3 of 5 files to Cairo. 2 stayed in Day 1.",
  );
  expect(actLine(batch(MOVE, 3), [day, other]), "two folders of one name").toBe(
    "Moved 3 of 5 files to Cairo. 2 stayed where they were.",
  );
  const nowhere: Stayed = { ...trips, at: { kind: "folder", folderId: 9, path: [] } };
  expect(actLine(batch(MOVE, 3), [nowhere])).toBe(
    "Moved 3 of 4 files to Cairo. 1 stayed where it was.",
  );
  const top: Stayed = { ...trips, at: { kind: "folder", folderId: 1, path: ["Pictures"] } };
  expect(actLine(batch(MOVE, 3), [top])).toBe("Moved 3 of 4 files to Cairo. 1 stayed in Pictures.");
});

test("a file waiting on the question, on a drive with no bin or no longer there is only not moved", () => {
  const trips = inFolder("Trips");
  expect(actLine(batch(DELETE, 12), [], 2)).toBe(
    "Moved 12 of 14 files to the Recycle Bin. 2 were not moved.",
  );
  expect(actLine(batch(DELETE, 1), [trips], 2)).toBe(
    "Moved 1 of 3 files to the Recycle Bin. 2 were not moved.",
  );
  const noBin = inFolder("Trips", { kind: "noBin", drive: "USB Drive (E:)" });
  expect(actLine(batch(DELETE, 1), [noBin])).toBe(
    "Moved 1 of 2 files to the Recycle Bin. 1 was not moved.",
  );
  const missing = inFolder("Trips", { kind: "notOnDisk", name: "a.jpg" });
  expect(actLine(batch(MOVE, 1), [trips, missing])).toBe(
    "Moved 1 of 3 files to Cairo. 2 were not moved.",
  );
});

test("an undo that came back in part is counted, and one where none did is turned round", () => {
  expect(undoBannerLine(undone(MOVE, 5, 3))).toBe("3 of 5 files are back in Trips");
  expect(undoBannerLine(undone(MOVE, 3, 0))).toBe("The 3 files could not go back to Trips");
  expect(undoBannerLine(undone(RENAME, 0, 0))).toBe("Lisboa could not be Lisbon again");
  expect(undoBannerLine(undone(INTO_INBOX, 214, 211))).toBe(
    "Lisbon and 211 of its 214 files are back in Trips",
  );
  const scattered: Act = { kind: "delete", from: null, one: null };
  expect(undoBannerLine(undone(scattered, 4, 2))).toBe("2 of 4 files are back where they were");
});

test("a verb's own banner counts what went, or says none did", () => {
  expect(movedBannerLine(3, 5, "Cairo")).toBe("3 of 5 files moved to Cairo");
  expect(deletedBannerLine(3, 5)).toBe("3 of 5 files went to the Recycle Bin");
  expect(deletedBannerLine(0, 5)).toBe("The 5 files could not go to the Recycle Bin");
  expect(deletedBannerLine(0, 1, "IMG_0031.jpg")).toBe(
    "IMG_0031.jpg could not go to the Recycle Bin",
  );
  expect(deletedBannerLine(3, 5, undefined, 1)).toBe(
    "3 of 5 files went to the Recycle Bin. 1 was no longer in the library.",
  );
  expect(deletedBannerLine(0, 5, undefined, 2)).toBe(
    "0 of 5 files went to the Recycle Bin. 2 were no longer in the library.",
  );
});

test("a delete that did not send every file counts what went, was gone and stayed", () => {
  expect(deletePartLine(40, 120)).toBe("Moved 40 of 120 files to the Recycle Bin.");
  expect(deletePartLine(40, 120, 1)).toBe(
    "Moved 40 of 120 files to the Recycle Bin. 1 was no longer in the library.",
  );
  expect(deletePartLine(8, 12, 3, [inFolder("Trips")])).toBe(
    "Moved 8 of 12 files to the Recycle Bin. 3 were no longer in the library. 1 stayed in Trips.",
  );
  expect(deletePartLine(8, 12, 3, [], 1)).toBe(
    "Moved 8 of 12 files to the Recycle Bin. 3 were no longer in the library. 1 was not moved.",
  );
});

test("each reason is said in the banner's own words", () => {
  expect(reasonText({ kind: "nameTaken", place: "Trips", name: "a.jpg", folder: false })).toBe(
    "Name taken in Trips",
  );
  expect(reasonText({ kind: "folderGone", name: "Egypt" })).toBe("Egypt is gone");
  expect(reasonText({ kind: "inUse" })).toBe("Open in another app");
  expect(reasonText({ kind: "permissionDenied" })).toBe("Permission denied");
  expect(reasonText({ kind: "notOnDisk", name: "a.jpg" })).toBe("No longer on disk");
  expect(reasonText({ kind: "changed" })).toBe("Changed since you asked");
  expect(reasonText({ kind: "otherDrive" })).toBe("Another drive is there now");
  expect(reasonText({ kind: "holds", name: "notes.txt", more: 0 })).toBe("Holds notes.txt");
  expect(reasonText({ kind: "holds", name: "notes.txt", more: 1 })).toBe(
    "Holds notes.txt and 1 more",
  );
  expect(reasonText({ kind: "holds", name: "notes.txt", more: 1204 })).toBe(
    `Holds notes.txt and ${(1204).toLocaleString()} more`,
  );
  expect(reasonText({ kind: "goneFromBin", name: "a.jpg", place: "Cairo" })).toBe(
    "Emptied from the Recycle Bin outside Filmstrip",
  );
  expect(reasonText({ kind: "binRefused" })).toBe("The Recycle Bin would not take it");
  expect(reasonText({ kind: "pathTooLong" })).toBe("Path too long for the Recycle Bin");
  expect(reasonText({ kind: "noHardLinks", drive: "Photos (F:)" })).toBe(
    "Photos (F:) cannot give it a hard link",
  );
  expect(reasonText({ kind: "sourceRemoved", source: "Phone" })).toBe("Phone was removed");
  expect(reasonText({ kind: "busy" })).toBe("The index is busy");
  expect(reasonText({ kind: "notIndexed" })).toBe("No longer in the index");
  expect(reasonText({ kind: "unsupported" })).toBe("Unsupported format");
  expect(reasonText({ kind: "unreadable" })).toBe("Could not be read");
  expect(reasonText({ kind: "noFfmpeg" })).toBe("ffmpeg not found");
  expect(reasonText({ kind: "other" })).toBe("Something went wrong");
});

/** One of every reason, so a new one fails to compile here until it is worded. */
const EVERY: { [K in Reason["kind"]]: Extract<Reason, { kind: K }> } = {
  nameTaken: { kind: "nameTaken", place: "Trips", name: "a.jpg", folder: false },
  folderGone: { kind: "folderGone", name: "Egypt" },
  inUse: { kind: "inUse" },
  permissionDenied: { kind: "permissionDenied" },
  notOnDisk: { kind: "notOnDisk", name: "a.jpg" },
  changed: { kind: "changed" },
  otherDrive: { kind: "otherDrive" },
  holds: { kind: "holds", name: "notes.txt", more: 2 },
  alreadyIn: { kind: "alreadyIn", place: "Cairo" },
  offline: { kind: "offline", source: "Phone" },
  sourceRemoved: { kind: "sourceRemoved", source: "Phone" },
  diskFull: { kind: "diskFull" },
  goneFromBin: { kind: "goneFromBin", name: "a.jpg", place: "Cairo" },
  binRefused: { kind: "binRefused" },
  noBin: { kind: "noBin", drive: "USB Drive (E:)" },
  pathTooLong: { kind: "pathTooLong" },
  noHardLinks: { kind: "noHardLinks", drive: "Photos (F:)" },
  busy: { kind: "busy" },
  notIndexed: { kind: "notIndexed" },
  unsupported: { kind: "unsupported" },
  unreadable: { kind: "unreadable" },
  noFfmpeg: { kind: "noFfmpeg" },
  forbiddenCharacter: { kind: "forbiddenCharacter", character: ":" },
  reservedName: { kind: "reservedName", name: "NUL.txt" },
  nameTooLong: { kind: "nameTooLong" },
  nameClash: {
    kind: "nameClash",
    path: ["Pictures", "Trips"],
    first: "Ägypten.jpg",
    second: "ägypten.jpg",
  },
  other: { kind: "other" },
};

test("every reason is worded as a phrase and as a sentence with one full stop", () => {
  for (const reason of Object.values(EVERY)) {
    const phrase = reasonText(reason);
    const sentence = reasonSentence(reason);
    expect(phrase, reason.kind).toMatch(/^\S.*[^.\s]$/);
    expect(sentence, reason.kind).toMatch(/[^.]\.$/);
  }
});

test("the sentences a launch's message box shares are worded as it words them", () => {
  const shared = JSON.parse(fixture) as { reason: Reason; sentence: string }[];
  expect(shared.length).toBeGreaterThan(0);
  for (const { reason, sentence } of shared) {
    expect(reasonSentence(reason), reason.kind).toBe(sentence);
  }
});

test("what the foot says when the Recycle Bin would not take what Delete sent it", () => {
  const at = (place: string) => ({
    kind: "folder" as const,
    folderId: place.length,
    path: ["Pictures", place],
  });
  const refused = (name: string, place = "Cairo"): Stayed => ({
    kind: "file",
    id: name.length,
    name,
    at: at(place),
    reason: { kind: "binRefused" },
  });
  const one = [refused("MVI_0412.mov")];
  const two = [refused("MVI_0412.mov"), refused("MVI_0415.mov")];

  expect(binRefusedLine(one)).toBe(
    "The Recycle Bin would not take MVI_0412.mov, so it stays in Cairo.",
  );
  expect(binRefusedLine(one, 4)).toBe(
    "Moved 4 of 5 files to the Recycle Bin. It would not take MVI_0412.mov, so it stays in Cairo.",
  );
  expect(binRefusedLine(one, 4, 2)).toBe(
    "Moved 4 of 7 files to the Recycle Bin. It would not take MVI_0412.mov, so it stays in Cairo.",
  );
  expect(binRefusedLine(one, 4, 2, 3)).toBe(
    "Moved 4 of 10 files to the Recycle Bin. 3 were no longer in the library. The Recycle Bin would not take MVI_0412.mov, so it stays in Cairo.",
  );
  expect(binRefusedLine(one, 0, 0, 1)).toBe(
    "Moved 0 of 2 files to the Recycle Bin. 1 was no longer in the library. The Recycle Bin would not take MVI_0412.mov, so it stays in Cairo.",
  );
  expect(binRefusedLine(two)).toBe(
    "The Recycle Bin would not take 2 files, so they stay in Cairo.",
  );
  expect(binRefusedLine([refused("a.mov"), refused("b.mov", "Lisbon")], 1)).toBe(
    "Moved 1 of 3 files to the Recycle Bin. It would not take 2 files, so they stay where they were.",
  );
  const [first, second] = [refused("a.mov", "Day 1"), refused("b.mov", "Day 1")];
  const elsewhere = { ...second, at: { kind: "folder" as const, folderId: 9, path: ["Day 1"] } };
  expect(binRefusedLine([first, elsewhere]), "two folders of one name").toBe(
    "The Recycle Bin would not take 2 files, so they stay where they were.",
  );
  expect(binRefusedDetail(1)).toBe(
    "It may be too large for the Recycle Bin, or the Recycle Bin is turned off. Nothing was deleted.",
  );
  expect(binRefusedDetail(2)).toMatch(/^They may be/);
});

test("rows are grouped under the place each is still in, named from the folder they share", () => {
  const at = (path: string[]) => ({ kind: "folder" as const, folderId: path.length, path });
  const row = (name: string, path: string[] | null, reason: Stayed["reason"]): Stayed => ({
    kind: "file",
    id: name.length,
    name,
    at: path ? at(path) : { kind: "trash" },
    reason,
  });
  const inUse = { kind: "inUse" } as const;
  const groups = stayedGroups([
    row("clip_0031.mov", ["Inbox", "Day 2"], inUse),
    row("IMG_0412.jpg", ["Inbox"], inUse),
    row("IMG_0450.jpg", ["Inbox", "Day 2"], { kind: "permissionDenied" }),
  ]);
  expect(groups.map((group) => [group.heading, group.rows.map((one) => one.name)])).toEqual([
    ["Still in Inbox", ["IMG_0412.jpg"]],
    ["Still in Inbox › Day 2", ["clip_0031.mov", "IMG_0450.jpg"]],
  ]);

  const alone = stayedGroups([row("a.jpg", ["Pictures", "Trips", "Cairo"], inUse)]);
  expect(alone[0]?.heading).toBe("Still in Cairo");
  expect(stayedGroups([row("a.jpg", null, inUse)])[0]?.heading).toBe("Still in the Trash");
  const gone = stayedGroups([
    row("a.jpg", ["Pictures", "Cairo"], { kind: "notOnDisk", name: "a" }),
  ]);
  expect(gone[0]?.heading).toBe("Gone from Cairo");

  const emptied = { kind: "goneFromBin", name: "b.jpg", place: "Cairo" } as const;
  const binned: Stayed = { ...row("b.jpg", null, emptied), at: { kind: "recycleBin" } };
  const ordered = stayedGroups([binned, row("c.jpg", null, inUse), row("d.jpg", ["Inbox"], inUse)]);
  expect(ordered.map((group) => group.heading)).toEqual([
    "Still in the Trash",
    "Still in Inbox",
    "Gone from the Recycle Bin",
  ]);
});

test("a file the index forgot is gone from where it was last, and has nothing left to retry", () => {
  const row = (name: string, at: Stayed["at"], reason: Stayed["reason"]): Stayed => ({
    kind: "file",
    id: name.charCodeAt(0),
    name,
    at,
    reason,
  });
  const forgotten = (name: string, path: string[], reason: Stayed["reason"]) =>
    row(name, { kind: "forgotten", path }, reason);
  const deleted = forgotten("a.jpg", ["Pictures", "Cairo"], { kind: "notOnDisk", name: "a.jpg" });
  const removed = forgotten("b.jpg", ["Phone"], { kind: "sourceRemoved", source: "Phone" });
  const cairo: Stayed["at"] = { kind: "folder", folderId: 2, path: ["Pictures", "Cairo"] };
  const still = row("c.jpg", cairo, { kind: "inUse" });

  expect(stayedGroups([deleted, still]).map((group) => group.heading)).toEqual([
    "Gone from Cairo",
    "Still in Cairo",
  ]);
  expect(stayedGroups([removed])[0]?.heading).toBe("Gone from Phone");
  expect([deleted, removed, still].map(letGo)).toEqual([true, true, false]);
  const emptied = { kind: "goneFromBin", name: "d.jpg", place: "Cairo" } as const;
  expect(letGo(row("d.jpg", { kind: "recycleBin" }, emptied))).toBe(true);
});

test("a file whose way back was in a removed source is still where it is, with nothing to retry", () => {
  const phone: Stayed["at"] = { kind: "folder", folderId: 3, path: ["Phone"] };
  const stays: Stayed = {
    kind: "file",
    id: 5,
    name: "pyramid.jpg",
    at: phone,
    reason: { kind: "sourceRemoved", source: "Library" },
  };

  expect(stayedGroups([stays])[0]?.heading).toBe("Still in Phone");
  expect(reasonText(stays.reason)).toBe("Library was removed");
  expect(letGo(stays)).toBe(true);
});

test("a copy undone on a drive with no Recycle Bin is still where it is, with nothing to retry", () => {
  const stays: Stayed = {
    kind: "file",
    id: 7,
    name: "IMG_0412.jpg",
    at: { kind: "folder", folderId: 6, path: ["Trips", "Cairo"] },
    reason: { kind: "noBin", drive: "USB Drive (E:)" },
  };

  expect(stayedGroups([stays])[0]?.heading).toBe("Still in Cairo");
  expect(reasonText(stays.reason)).toBe("USB Drive (E:) has no Recycle Bin");
  expect(letGo(stays)).toBe(true);
});

test("a name field says where the name is taken, or why else it was refused", () => {
  const taken = { kind: "nameTaken", place: "Trips", name: "Cairo", folder: true } as const;
  expect(refusedName({ kind: "refused", reason: taken })).toBe(
    "Trips already has a folder named Cairo.",
  );
  expect(refusedName({ kind: "refused", reason: { kind: "inUse" } })).toBe(
    "It is open in another app.",
  );
  expect(refusedName({ kind: "refused", reason: { kind: "notIndexed" } })).toBe(
    "No longer in the index.",
  );
  expect(refusedName({ kind: "invalid", reason: { kind: "other" } })).toBeNull();
});

test("a name holding a character Windows refuses is refused with the character named", () => {
  const holding = (character: string) => ({
    kind: "refused" as const,
    reason: { kind: "forbiddenCharacter" as const, character },
  });
  expect(refusedName(holding(":"))).toBe("A name cannot contain “:”.");
  expect(refusedName(holding("	"))).toBe("A name cannot contain a control character.");
});

test("an act that failed names what it could not do, the file by name or the files counted", () => {
  const one = [{ id: 1, diskName: "_DSC4411.ARW" }];
  const two = [...one, { id: 2, diskName: "_DSC4412.ARW" }];
  expect(nameOrCount(one)).toBe("_DSC4411.ARW");
  expect(nameOrCount([{ id: 1 }])).toBe(1);
  expect(nameOrCount(two)).toBe(2);
  expect(shownFailed("_DSC4411.ARW")).toBe("Could not show _DSC4411.ARW in Explorer.");
  expect(copiedFailed("_DSC4411.ARW")).toBe("Could not copy _DSC4411.ARW.");
  expect(copiedFailed(1)).toBe("Could not copy 1 file.");
  expect(pathsFailed("_DSC4411.ARW")).toBe("Could not copy the path of _DSC4411.ARW.");
  expect(pathsFailed(1)).toBe("Could not copy the path of 1 file.");
  expect(pathsFailed(3)).toBe("Could not copy the paths of 3 files.");
  expect(movedFailed(3, "Lisbon")).toBe("Could not move 3 files to Lisbon.");
  expect(restoredFailed(1, null)).toBe("Could not restore 1 file.");
  expect(favouriteFailed("Lisbon", false)).toBe("Could not favourite Lisbon.");
  expect(favouriteFailed(2, true)).toBe("Could not remove 2 files from favourites.");
  expect(whyFailed({ kind: "db", reason: { kind: "busy" } })).toBe(
    "The index is busy. Try again in a moment.",
  );
});

test("a folder's delete asks, and says what went when the folder stayed, as the table words it", () => {
  expect(holdsLine("Lisbon", 214, true)).toBe("Lisbon holds 214 files. Where should they go?");
  expect(holdsLine("Lisbon", 1, true)).toBe("Lisbon holds 1 file. Where should it go?");
  expect(holdsLine("Lisbon", 214, false)).toBe("Lisbon holds 214 files. Delete them too?");
  expect(holdsLine("Lisbon", 1, false)).toBe("Lisbon holds 1 file. Delete it too?");
  expect(folderStayedLine("Lisbon", 211, 214, "Inbox", 0, 3)).toBe(
    "Moved 211 of Lisbon’s 214 files to Inbox. 3 stayed in Lisbon.",
  );
  expect(folderStayedLine("Lisbon", 213, 214, "Inbox", 0, 0)).toBe(
    "Moved 213 of Lisbon’s 214 files to Inbox. Lisbon could not be deleted.",
  );
  expect(folderStayedLine("Trips", 5, 5, null, 0, 0)).toBe(
    "Moved Trips’ 5 files to the Recycle Bin. Trips could not be deleted.",
  );
  expect(folderStayedBanner("Lisbon", 214, 214, "Inbox")).toBe(
    "Lisbon could not be deleted. Its 214 files are in Inbox.",
  );
  expect(folderStayedBanner("Lisbon", 211, 214, "Inbox")).toBe(
    "211 of Lisbon’s 214 files are in Inbox. Lisbon could not be deleted.",
  );
  expect(folderStayedBanner("Lisbon", 211, 214, null)).toBe(
    "211 of Lisbon’s 214 files are in the Trash. Lisbon could not be deleted.",
  );
  expect(folderStayedBanner("Egypt", 0, 0, null)).toBe("Egypt could not be deleted");
});

test("Restore says what came back, whole or in part, and its undo what went", () => {
  const one: Act = { kind: "restore", to: "Cairo", one: "IMG_0031.jpg" };
  expect(actLine(batch(one, 1))).toBe("Restored IMG_0031.jpg to Cairo.");
  expect(undoneLine(undone(one, 1))).toBe("IMG_0031.jpg is back in the Trash.");
  const scattered: Act = { kind: "restore", to: null, one: null };
  expect(actLine(batch(scattered, 2), [inTrash, inTrash])).toBe(
    "Restored 2 of 4 files. 2 stayed in the Trash.",
  );
  expect(actLine(batch(scattered, 2), [inTrash, emptied])).toBe(
    "Restored 2 of 4 files. 2 were not restored.",
  );
  expect(actLine(batch(one, 2), [emptied])).toBe(
    "Restored 2 of 3 files to Cairo. 1 was not restored.",
  );
  expect(restoredBannerLine(0, 1, "Egypt", true, "IMG_0052.jpg")).toBe(
    "IMG_0052.jpg could not go back to Egypt",
  );
  expect(restoredBannerLine(2, 4, null, true)).toBe("2 of 4 files are back where they were");
  expect(restoredBannerLine(2, 4, "Cairo", true)).toBe("2 of 4 files are back in Cairo");
  expect(restoredBannerLine(0, 1, "People", false, "a.jpg")).toBe("a.jpg could not go to People");
});

test("an act on the tags screen says what it touched, and undoing it puts the term back", () => {
  const retag = (change: Extract<Act, { kind: "retag" }>["change"]): Act => ({
    kind: "retag",
    change,
  });
  const rows: [Act, number, number, string, string][] = [
    [
      retag({ kind: "mergeTags", from: "dawn", into: "golden hour" }),
      38,
      2,
      "Merged the tag dawn into golden hour on 38 files and 2 folders.",
      "The tag dawn is back on 38 files and 2 folders.",
    ],
    [
      retag({ kind: "renameTag", from: "dawn", to: "first light" }),
      38,
      0,
      "Renamed the tag dawn to first light on 38 files.",
      "The tag first light is dawn again.",
    ],
    [
      retag({ kind: "deleteTag", tag: "winter" }),
      0,
      0,
      "Deleted the tag winter.",
      "The tag winter is back.",
    ],
    [
      retag({ kind: "deleteKey", key: "place" }),
      640,
      2,
      "Deleted the label key place from 640 files and 2 folders.",
      "The label key place is back on 640 files and 2 folders.",
    ],
    [
      retag({ kind: "mergeValues", key: "trip", from: "nile 2019", into: "egypt 2024" }),
      310,
      1,
      "Merged the label trip: nile 2019 into trip: egypt 2024 on 310 files and 1 folder.",
      "The label trip: nile 2019 is back on 310 files and 1 folder.",
    ],
    [
      retag({ kind: "renameValue", key: "trip", from: "nile 2019", to: "nile 2020" }),
      310,
      1,
      "Renamed the label trip: nile 2019 to trip: nile 2020 on 310 files and 1 folder.",
      "The label trip: nile 2020 is trip: nile 2019 again.",
    ],
  ];
  for (const [act, files, folders, line, back] of rows) {
    const done = batch(act, files, folders);
    expect(actLine(done)).toBe(line);
    expect(
      undoneLine({
        batch: done,
        filesBack: files,
        foldersBack: folders,
        stayed: [],
        stopped: false,
      }),
    ).toBe(back);
  }
});

test("a label key's lines name it as a label key, never a key alone", () => {
  const renamed: Act = { kind: "retag", change: { kind: "renameKey", from: "place", to: "where" } };
  expect(actLine(batch(renamed, 12, 0))).toBe("Renamed the label key place to where on 12 files.");
  expect(undoneLine(undone(renamed, 12))).toBe("The label key where is place again.");
  const merged: Act = {
    kind: "retag",
    change: { kind: "mergeKeys", from: "place", into: "where" },
  };
  expect(actLine(batch(merged, 0, 0))).toBe("Merged the label key place into where.");
  expect(undoBannerLine(undone(merged, 0, 0))).toBe("The label key place could not come back");
});

test("a copy says what came in, whole, stopped or in part, and its undo what left", () => {
  const files: Act = { kind: "copy", to: "Lisbon", one: null, folder: null, folders: 0 };
  const lone: Act = { kind: "copy", to: "Lisbon", one: "IMG_5001.jpg", folder: null, folders: 0 };
  const tree: Act = { kind: "copy", to: "Lisbon", one: null, folder: "Alexandria", folders: 1 };
  const mix: Act = { kind: "copy", to: "Lisbon", one: null, folder: null, folders: 2 };
  expect(actLine(batch(files, 3))).toBe("Copied 3 files to Lisbon.");
  expect(actLine(batch(lone, 1))).toBe("Copied IMG_5001.jpg to Lisbon.");
  expect(actLine(batch(tree, 214, 3))).toBe("Copied Alexandria and its 214 files to Lisbon.");
  expect(actLine(batch(mix, 219, 4))).toBe("Copied 219 files and 2 folders to Lisbon.");
  expect(actLine(batch(files, 117), [], 3)).toBe(
    "Copied 117 of 120 files to Lisbon. 3 were not copied.",
  );
  expect(actLine(batch(files, 119), [], 1)).toBe(
    "Copied 119 of 120 files to Lisbon. 1 was not copied.",
  );
  expect(copyCancelledLine(batch(files, 412), 1200)).toBe("Copied 412 of 1,200 files to Lisbon.");
  expect(copiedBannerLine(117, 120, "Lisbon")).toBe("117 of 120 files came into Lisbon");
  expect(copiedBannerLine(0, 214, "Lisbon", "Alexandria")).toBe(
    "Alexandria could not come into Lisbon",
  );
  const rows = (...kinds: Stayed["kind"][]): Stayed[] =>
    kinds.map((kind, at) => ({
      ...{ kind, id: 0, name: `${kind} ${at}`, reason: { kind: "inUse" } },
      at: { kind: "outside", dir: "C:\\Users\\Ana\\Downloads", into: 4 },
    }));
  expect(leftOutBannerLine(rows("file"), "Lisbon")).toBe("file 0 could not come into Lisbon");
  expect(leftOutBannerLine(rows("folder"), "Lisbon")).toBe("folder 0 could not come into Lisbon");
  expect(leftOutBannerLine(rows("file", "file"), "Lisbon")).toBe(
    "The 2 files could not come into Lisbon",
  );
  expect(leftOutBannerLine(rows("file", "folder", "file"), "Lisbon")).toBe(
    "2 files and 1 folder could not come into Lisbon",
  );
  expect(leftOutBannerLine(rows("folder", "folder"), "Lisbon")).toBe(
    "2 folders could not come into Lisbon",
  );
  expect(undoneLine(undone(files, 3))).toBe("3 files left Lisbon for the Trash.");
  expect(undoBannerLine(undone(files, 3, 2))).toBe("2 of 3 files left Lisbon for the Trash");
  expect(reasonText({ kind: "alreadyIn", place: "Cairo" })).toBe("Already in Cairo");
});

test("what a copy left outside the library is grouped under the directory it is still in", () => {
  const outside = (name: string, dir: string): Stayed => ({
    kind: "file",
    id: 0,
    name,
    at: { kind: "outside", dir, into: 1 },
    reason: { kind: "inUse" },
  });
  const groups = stayedGroups([
    outside("IMG_5004.jpg", "C:\\Users\\Ana\\Downloads"),
    outside("IMG_5017.jpg", "C:\\Users\\Ana\\downloads"),
    outside("clip.mov", "E:\\DCIM\\100CANON"),
  ]);
  expect(groups.map((group) => [group.heading, group.rows.length])).toEqual([
    ["Still in Downloads", 2],
    ["Still in 100CANON", 1],
  ]);
});

test("a drive with no Recycle Bin is named, two are, three or more are counted", () => {
  expect(noBinHead(["USB Drive (E:)"], 1, 1)).toBe("USB Drive (E:) has no Recycle Bin");
  expect(noBinHead(["USB Drive (E:)", "SD Card (F:)"], 4, 4)).toBe(
    "USB Drive (E:) and SD Card (F:) have no Recycle Bin",
  );
  expect(noBinHead(["E", "F", "G"], 3, 3)).toBe("3 drives have no Recycle Bin");
  expect(noBinHead(["USB Drive (E:)"], 3, 15)).toBe(
    "3 of 15 files are on a drive with no Recycle Bin",
  );
  expect(noBinHead(["E", "F"], 1, 15)).toBe("1 of 15 files is on drives with no Recycle Bin");
  expect(reasonText({ kind: "noBin", drive: "USB Drive (E:)" })).toBe(
    "USB Drive (E:) has no Recycle Bin",
  );
});

test("the question says what goes permanently, its size, and what went to the Recycle Bin", () => {
  const mb = 1024 * 1024;
  const file = (name: string, bytes: number) => ({ name, bytes });
  expect(noBinDetail([file("MVI_0412.mov", 12 * mb)], 1, 0)).toBe(
    "Permanently delete MVI_0412.mov, 12 MB? Undo cannot bring it back.",
  );
  const three = [file("a.jpg", mb), file("b.jpg", mb), file("c.jpg", 2 * mb)];
  expect(noBinDetail(three, 3, 0)).toBe(
    "Permanently delete 3 files, 4 MB? Undo cannot bring them back.",
  );
  expect(noBinDetail(three, 15, 12)).toBe(
    "Permanently delete them, 4 MB? Undo cannot bring them back. The other 12 went to the Recycle Bin.",
  );
  expect(noBinDetail(three, 15, 10)).toBe(
    "Permanently delete them, 4 MB? Undo cannot bring them back. 10 of the other 12 went to the Recycle Bin.",
  );
  expect(folderNoBinDetail(["USB Drive (E:)"], 214, 214, 3 * mb)).toBe(
    "USB Drive (E:) has no Recycle Bin. Its 214 files, 3 MB, will be deleted permanently. Undo cannot bring them back.",
  );
  expect(folderNoBinDetail(["USB Drive (E:)"], 2, 5, mb)).toBe(
    "USB Drive (E:) has no Recycle Bin. 2 of the 5 files, 1 MB, will be deleted permanently. Undo cannot bring them back.",
  );
  expect(folderNoBinDetail(["USB Drive (E:)"], 1, 5, mb)).toBe(
    "USB Drive (E:) has no Recycle Bin. 1 of the 5 files, 1 MB, will be deleted permanently. Undo cannot bring it back.",
  );
  expect(folderNoBinDetail(["USB Drive (E:)"], 1, 1, mb)).toBe(
    "USB Drive (E:) has no Recycle Bin. Its file, 1 MB, will be deleted permanently. Undo cannot bring it back.",
  );
  expect(folderNoBinDetail(["E", "F"], 5, 5, mb)).toBe(
    "E and F have no Recycle Bin. The 5 files, 1 MB, will be deleted permanently. Undo cannot bring them back.",
  );
  expect(folderNoBinDetail(["E", "F"], 2, 5, mb)).toBe(
    "E and F have no Recycle Bin. 2 of the 5 files, 1 MB, will be deleted permanently. Undo cannot bring them back.",
  );
});

test("a kept folder's line counts what stayed only when the files known to be in it are all of them", () => {
  const list = (count: number) => ({
    made: 0,
    on: {},
    files: Array.from({ length: count }, (_, at) => ({
      uuid: `${at}`,
      seen: { size: 1, mtime: 1, dir: null },
    })),
  });
  const report = (refused: Stayed[], left: number): DeleteReport => ({
    deleted: false,
    refused,
    outright: 0,
    left: list(left),
  });
  const line = (carried: number, whole: number, one: DeleteReport) =>
    folderStayedLine("Lisbon", carried, whole, null, 0, stayedInside(one));
  const holds: Reason = { kind: "holds", name: "new.jpg", more: 0 };
  const folder = (id: number, reason: Reason): Stayed => ({
    ...inFolder("Lisbon", reason),
    kind: "folder",
    id,
  });

  expect(line(37, 40, report([folder(1, holds)], 0)), "three moved out, a new one keeps it").toBe(
    "Moved 37 of Lisbon’s 40 files to the Recycle Bin. Lisbon could not be deleted.",
  );
  expect(line(36, 40, report([inFolder("Lisbon")], 1)), "three moved out, one refused").toBe(
    "Moved 36 of Lisbon’s 40 files to the Recycle Bin. Lisbon could not be deleted.",
  );
  expect(line(37, 40, report([folder(2, { kind: "inUse" })], 3)), "a subfolder of three").toBe(
    "Moved 37 of Lisbon’s 40 files to the Recycle Bin. 3 stayed in Lisbon.",
  );
  const changed = inFolder("Lisbon", { kind: "changed" });
  expect(line(38, 40, report([inFolder("Lisbon"), changed], 1)), "one changed since").toBe(
    "Moved 38 of Lisbon’s 40 files to the Recycle Bin. 2 stayed in Lisbon.",
  );
  const missing = inFolder("Lisbon", { kind: "notOnDisk", name: "a.jpg" });
  expect(line(39, 40, report([missing], 1)), "one gone from the disk").toBe(
    "Moved 39 of Lisbon’s 40 files to the Recycle Bin. Lisbon could not be deleted.",
  );
  expect(folderKeptLine("Lisbon", 0, 37, 40, 0, 0)).toBe(
    "Deleted 37 of Lisbon’s 40 files permanently. Lisbon could not be deleted.",
  );
});

test("what went permanently is said with no Undo, and what would not go is named", () => {
  const kept = (name: string, place = "Lisbon"): Stayed => ({
    kind: "file",
    id: name.length,
    name,
    at: { kind: "folder", folderId: place.length, path: ["Pictures", place] },
    reason: { kind: "inUse" },
  });
  expect(forGoodLine(3, ["USB Drive (E:)"])).toBe(
    "Permanently deleted 3 files from USB Drive (E:).",
  );
  expect(forGoodLine(1, ["USB Drive (E:)"], "a.jpg")).toBe(
    "Permanently deleted a.jpg from USB Drive (E:).",
  );
  expect(forGoodLine(5, ["E", "F"])).toBe("Permanently deleted 5 files.");
  expect(forGoodKeptLine([kept("DSC_0102.jpg")], 2)).toBe(
    "Permanently deleted 2 of 3 files. DSC_0102.jpg could not be deleted and stays in Lisbon.",
  );
  expect(forGoodKeptLine([kept("a.jpg"), kept("b.jpg", "Porto")], 0)).toBe(
    "2 files could not be deleted and stay where they were.",
  );
  expect(forGoodPartLine(300, 1204)).toBe("Permanently deleted 300 of 1,204 files.");
  expect(forGoodKeptLine([kept("DSC_0102.jpg")], 300, 1204)).toBe(
    "Permanently deleted 300 of 1,204 files. DSC_0102.jpg could not be deleted and stays in Lisbon.",
  );
  expect(forGoodKeptLine([kept("DSC_0102.jpg")], 0, 1204)).toBe(
    "Permanently deleted 0 of 1,204 files. DSC_0102.jpg could not be deleted and stays in Lisbon.",
  );
  expect(forGoodPartLine(8, 12, 4)).toBe(
    "Permanently deleted 8 of 12 files. 4 were no longer in the library.",
  );
  expect(forGoodPartLine(11, 12, 1)).toBe(
    "Permanently deleted 11 of 12 files. 1 was no longer in the library.",
  );
  expect(forGoodKeptLine([kept("DSC_0102.jpg")], 1200, 1204, 3)).toBe(
    "Permanently deleted 1,200 of 1,204 files. 3 were no longer in the library, and DSC_0102.jpg could not be deleted and stays in Lisbon.",
  );
  expect(forGoodKeptLine([kept("a.jpg"), kept("b.jpg", "Porto")], 0, 12, 10)).toBe(
    "Permanently deleted 0 of 12 files. 10 were no longer in the library, and 2 files could not be deleted and stay where they were.",
  );
  expect(folderDeletedLine("Lisbon", 0, 214)).toBe("Deleted Lisbon and its 214 files permanently.");
  expect(folderDeletedLine("Trips", 1, 2)).toBe(
    "Deleted Trips and its 3 files, 2 of them permanently.",
  );
  expect(folderDeletedLine("Trips", 3, 0)).toBe("Deleted Trips and its 3 files.");
  expect(folderKeptLine("Lisbon", 0, 213, 214, 0, 1)).toBe(
    "Deleted 213 of Lisbon’s 214 files permanently. 1 stayed in Lisbon.",
  );
  expect(folderKeptLine("Trips", 1, 2, 4, 0, 1)).toBe(
    "Deleted 3 of Trips’ 4 files, 2 of them permanently. 1 stayed in Trips.",
  );
  expect(folderKeptLine("Trips", 1, 0, 4, 0, 3)).toBe(
    "Moved 1 of Trips’ 4 files to the Recycle Bin. 3 stayed in Trips.",
  );
  expect(folderKeptLine("Lisbon", 0, 214, 214, 0, 0)).toBe(
    "Deleted Lisbon’s 214 files permanently. Lisbon could not be deleted.",
  );
  expect(folderKeptLine("Lisbon", 0, 0, 1, 0, 1)).toBeNull();
  expect(folderKeptBanner("Lisbon", 0, 213, 214)).toBe(
    "213 of Lisbon’s 214 files are gone permanently. Lisbon could not be deleted.",
  );
  expect(folderKeptBanner("Trips", 1, 2, 3)).toBe(
    "Trips could not be deleted. Its 3 files are gone, 2 of them permanently.",
  );
  expect(folderKeptBanner("Lisbon", 0, 0, 214)).toBe(
    "Lisbon and its 214 files could not be deleted",
  );
  expect(folderKeptBanner("Lisbon", 0, 214, 214)).toBe(
    "Lisbon could not be deleted. Its 214 files are gone permanently.",
  );
  expect(folderKeptBanner("Lisbon", 0, 0, 0)).toBe("Lisbon could not be deleted");
});

test("a folder's delete counts the files no longer in the library beside those it deleted", () => {
  expect(folderDeletedLine("Lisbon", 0, 30, 40, 10)).toBe(
    "Deleted Lisbon and 30 of its 40 files permanently. 10 were no longer in the library.",
  );
  expect(folderDeletedLine("Lisbon", 39, 0, 40, 1)).toBe(
    "Deleted Lisbon and 39 of its 40 files. 1 was no longer in the library.",
  );
  expect(folderDeletedLine("Lisbon", 0, 0, 40, 40)).toBe(
    "Deleted Lisbon. Its 40 files were no longer in the library.",
  );
  expect(folderKeptLine("Lisbon", 0, 30, 40, 9, 1)).toBe(
    "Deleted 30 of Lisbon’s 40 files permanently. 9 were no longer in the library. 1 stayed in Lisbon.",
  );
  expect(folderKeptLine("Lisbon", 30, 0, 40, 9, 1)).toBe(
    "Moved 30 of Lisbon’s 40 files to the Recycle Bin. 9 were no longer in the library. 1 stayed in Lisbon.",
  );
  expect(folderKeptLine("Lisbon", 0, 0, 40, 9, 31)).toBeNull();
  expect(folderKeptBanner("Lisbon", 0, 30, 40, 9)).toBe(
    "30 of Lisbon’s 40 files are gone permanently. 9 were no longer in the library. Lisbon could not be deleted.",
  );
  expect(folderKeptBanner("Lisbon", 30, 0, 40, 9)).toBe(
    "30 of Lisbon’s 40 files are in the Trash. 9 were no longer in the library. Lisbon could not be deleted.",
  );
  for (const banner of [
    folderKeptBanner("Lisbon", 0, 0, 40, 9),
    folderStayedBanner("Lisbon", 0, 40, null, 9),
  ])
    expect(banner).toBe(
      "9 of Lisbon’s 40 files were no longer in the library. Lisbon could not be deleted.",
    );
  expect(folderCancelledLine("Lisbon", 0, 3, 40, 4)).toBe(
    "Deleted 3 of Lisbon’s 40 files permanently. 4 were no longer in the library. Lisbon stays.",
  );
  expect(folderCancelledLine("Lisbon", 0, 0, 40, 40)).toBe(
    "Lisbon’s 40 files were no longer in the library. Lisbon stays.",
  );
  expect(folderCancelledLine("Lisbon", 0, 0, 40)).toBeNull();
});

test("a folder's delete into the Sorting Box that stopped names it, though only a subfolder went", () => {
  const stopped = (moved: number, stays = true) =>
    folderCancelledLine("Trips", moved, 0, 5, 0, stays, "Sorting Box");
  expect(stopped(5)).toBe("Moved Trips’ 5 files to Sorting Box. Trips stays.");
  expect(stopped(4)).toBe("Moved 4 of Trips’ 5 files to Sorting Box. Trips stays.");
  expect(stopped(4, false)).toBe("Moved 4 of Trips’ 5 files to Sorting Box.");
  expect(stopped(0)).toBe("Moved 0 of Trips’ 5 files to Sorting Box. Trips stays.");
});

test("a failed undo names its act in one sentence, or says only why when the act could not be read", () => {
  const full = { kind: "io", reason: { kind: "diskFull" } };
  expect(undoFailedLine(batch(MOVE, 3), full)).toBe(
    "Could not undo “Moved 3 files to Cairo”. The disk is full.",
  );
  expect(undoFailedLine(batch(INTO_INBOX, 4), full)).toBe(
    "Could not undo “Deleted Lisbon”. The disk is full.",
  );
  expect(undoFailedLine(batch(TO_TRASH, 4), new Error("database is locked"))).toBe(
    "Could not undo “Deleted Lisbon and its 4 files”. Something went wrong.",
  );
  expect(undoFailedLine(null, full)).toBe("Could not undo. The disk is full.");
});

test("a redo that went in part is counted as its act's banner counts it, or turned round", () => {
  expect(redoBannerLine(undone(MOVE, 5, 3))).toBe("3 of 5 files moved to Cairo");
  expect(redoBannerLine(undone(MOVE, 3, 0))).toBe("The 3 files could not go to Cairo");
  expect(redoBannerLine(undone(DELETE, 4, 1))).toBe("1 of 4 files went to the Recycle Bin");
  expect(redoBannerLine(undone(RENAME, 0, 0))).toBe("Lisbon could not be Lisboa again");
  expect(redoBannerLine(undone(CREATE, 0, 0))).toBe("Egypt could not come back to Trips");
  expect(redoBannerLine(undone(MOVED_FOLDER, 0, 0))).toBe("Lisbon could not go to Archive");
  const folder: Stayed = {
    kind: "folder",
    id: 9,
    name: "Lisbon",
    at: { kind: "folder", folderId: 4, path: ["Library", "Trips"] },
    reason: { kind: "holds", name: "tram.jpg", more: 0 },
  };
  expect(redoBannerLine(undone(TO_TRASH, 3, 2, [folder]))).toBe(
    "2 of Lisbon’s 3 files are in the Trash. Lisbon could not be deleted.",
  );
});

test("a redo a newer act stopped with rows that stayed says it stopped in its banner too", () => {
  const stop = "A newer act stopped the redo.";
  expect(redoBannerLine({ ...undone(MOVE, 5, 2), stopped: true })).toBe(
    `2 of 5 files moved to Cairo. ${stop}`,
  );
  expect(redoBannerLine({ ...undone(DELETE, 4, 0), stopped: true })).toBe(
    `The 4 files could not go to the Recycle Bin. ${stop}`,
  );
});

test("a failed redo names its act in one sentence, or says only why when the act could not be read", () => {
  const full = { kind: "io", reason: { kind: "diskFull" } };
  expect(redoFailedLine(batch(MOVE, 3), full)).toBe(
    "Could not redo “Moved 3 files to Cairo”. The disk is full.",
  );
  expect(redoFailedLine(null, full)).toBe("Could not redo. The disk is full.");
});

test("a redo a newer act stopped counts what went and says it stopped", () => {
  const stopped = (act: Act, files: number, back: number) => ({
    ...undone(act, files, back),
    stopped: true,
  });
  const stop = "A newer act stopped the redo.";
  expect(redoStoppedLine(stopped(MOVE, 3, 2))).toBe(`Moved 2 of 3 files to Cairo. ${stop}`);
  expect(redoStoppedLine(stopped(DELETE, 4, 1))).toBe(
    `Moved 1 of 4 files to the Recycle Bin. ${stop}`,
  );
  expect(redoStoppedLine(stopped(TO_TRASH, 214, 100))).toBe(
    `Redid part of “Deleted Lisbon and its 214 files”. ${stop}`,
  );
  const restore: Act = { kind: "restore", to: "Cairo", one: null };
  expect(redoStoppedLine(stopped(restore, 5, 2))).toBe(`Restored 2 of 5 files to Cairo. ${stop}`);
  const scattered: Act = { kind: "restore", to: null, one: null };
  expect(redoStoppedLine(stopped(scattered, 5, 2))).toBe(`Restored 2 of 5 files. ${stop}`);

  const files: Act = { kind: "copy", to: "Lisbon", one: null, folder: null, folders: 0 };
  expect(redoStoppedLine(stopped(files, 10, 4))).toBe(`Copied 4 of 10 files to Lisbon. ${stop}`);
  const folders = (act: Act, files: number, folders: number, foldersBack: number) => ({
    batch: batch(act, files, folders),
    filesBack: 0,
    foldersBack,
    stayed: [],
    stopped: true,
  });
  const tree: Act = { kind: "copy", to: "Lisbon", one: null, folder: "Alexandria", folders: 1 };
  expect(redoStoppedLine(folders(tree, 10, 3, 1))).toBe(
    `Copied Alexandria to Lisbon but none of its 10 files. ${stop}`,
  );
  const mix: Act = { kind: "copy", to: "Lisbon", one: null, folder: null, folders: 2 };
  expect(redoStoppedLine(folders(mix, 0, 3, 1))).toBe(`Copied 1 of 3 folders to Lisbon. ${stop}`);
});
