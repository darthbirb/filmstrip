import { expect, test } from "vitest";

import { refusedTitle, tidied } from "./folder-name";

test("a name loses the space before it and the full stops and spaces after it", () => {
  expect(tidied("  Khan. . ")).toBe("Khan");
  expect(tidied("St. Mark’s")).toBe("St. Mark’s");
  expect(tidied(" . ")).toBe("");
});

test("a name Windows would not take is refused with why, one character at a time", () => {
  expect(refusedTitle("Khan: day?")).toEqual({ kind: "forbiddenCharacter", character: ":" });
  expect(refusedTitle("a\tb")).toEqual({ kind: "forbiddenCharacter", character: "\t" });
  for (const name of ["CON", "nul.txt", "Aux.", "com1 .old"])
    expect(refusedTitle(name)?.kind, name).toBe("reservedName");
  expect(refusedTitle(" nul.txt. ")).toEqual({ kind: "reservedName", name: "nul.txt" });
  expect(refusedTitle("k".repeat(256))).toEqual({ kind: "nameTooLong" });
  for (const name of ["Console", "COM10", "Khan.", "", "k".repeat(255)])
    expect(refusedTitle(name), name).toBeNull();
});
