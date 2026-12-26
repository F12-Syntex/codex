import test from "node:test";
import assert from "node:assert/strict";
import { indexNames, linkNames } from "./shared/knowledge/name-links";
import { relationText } from "./shared/knowledge/relation-text";

const index = indexNames([
  { id: "kim", name: "Kim" }, { id: "dokja", name: "Kim Dokja" }, { id: "fool", name: "The Fool" }, { id: "x", name: "X" },
  { id: "twin-a", name: "Audrey" }, { id: "twin-b", name: "audrey" }, { id: "quoted", name: "'Monster'" },
]);
const ids = (text: string, self?: string) => linkNames(text, index, self).filter((s) => s.id).map((s) => `${s.id}:${s.text}`);

test("the longest name wins, whole words only", () => {
  assert.deepEqual(ids("Kim Dokja met Kim, not Kimchi."), ["dokja:Kim Dokja", "kim:Kim"]);
  assert.deepEqual(ids("the fool's errand"), ["fool:the fool"]);
  assert.deepEqual(ids("Pathway 'Monster' Sequence 9"), ["quoted:'Monster'"]);
});

test("one letter is no name, the first of two equal names is linked, and an entry doesn't link itself", () => {
  assert.deepEqual(ids("X and Audrey"), ["twin-a:Audrey"]);
  assert.deepEqual(ids("Kim Dokja and Kim", "dokja"), ["kim:Kim", "kim:Kim"]);
});

test("the pieces put together are the text", () => {
  for (const t of ["", "K", "Kim", "a Kim b", "“Kim Dokja”—The Fool"]) assert.equal(linkNames(t, index).map((s) => s.text).join(""), t);
});

test("a connection reads as words", () => {
  assert.equal(relationText("is-associated-with"), "is associated with");
  assert.equal(relationText("member_of"), "member of");
  assert.equal(relationText("half-brother of"), "half-brother of");
});
