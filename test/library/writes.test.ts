import { strict as assert } from "node:assert";
import { afterEach, describe, test } from "node:test";
import * as vscode from "vscode";
import type { Card, Lesson } from "../../src/contracts";
import { JsonDocument } from "../../src/library/jsonDocument";
import { ensureFolderEntry, ensureLessonEntry, writeLessonDate, writeLessonOrder } from "../../src/library/writes";
import { fileText, resetFiles, seedFile } from "../stubs/vscode";

const JSON_PATH = "C:/library/library.json";
const JSON_URI = vscode.Uri.file(JSON_PATH);

interface Written {
   [key: string]: { lessons?: Record<string, unknown>[]; folders?: Record<string, unknown>[] };
}

function seedLibrary(value: unknown): void {
   const text = JSON.stringify(value, undefined, 2);
   seedFile(JSON_PATH, text);
}

function written(): Written {
   const text = fileText(JSON_PATH);
   assert.ok(text !== undefined);
   return JSON.parse(text) as Written;
}

function automaticLesson(name: string): Lesson {
   const uri = vscode.Uri.file(`C:/library/${name}`);
   const cardUri = vscode.Uri.file("C:/library/week1");
   const card: Card = { uri: cardUri, name: "week1", exists: true, isFolder: true, day: "2026-10-19", meta: {}, lessons: [], folders: [], jsonUri: JSON_URI, key: "week1" };
   return { uri, exists: true, listed: false, discovered: true, folderPath: "", meta: { name }, card, day: "2026-10-19" };
}

afterEach(() => {
   resetFiles();
});

describe("ensureLessonEntry", () => {
   test("returns the index of an entry that is already there without changing the text", async () => {
      seedLibrary({ week1: { lessons: [{ name: "week1/a.cs" }, { name: "week1/b.cs" }] } });
      const doc = await JsonDocument.open(JSON_URI);
      const before = doc.textOf();
      assert.equal(ensureLessonEntry(doc, "week1", "week1/b.cs"), 1);
      assert.equal(doc.textOf(), before);
   });

   test("appends a name only entry for a file that was not listed", async () => {
      seedLibrary({ week1: { lessons: [{ name: "week1/a.cs" }] } });
      const doc = await JsonDocument.open(JSON_URI);
      assert.equal(ensureLessonEntry(doc, "week1", "week1/b.cs"), 1);
      const card = doc.data().week1 as { lessons: unknown[] };
      assert.deepEqual(card.lessons, [{ name: "week1/a.cs" }, { name: "week1/b.cs" }]);
   });

   test("creates the lessons list on a card that has none", async () => {
      seedLibrary({ week1: {} });
      const doc = await JsonDocument.open(JSON_URI);
      assert.equal(ensureLessonEntry(doc, "week1", "week1/a.cs"), 0);
      const card = doc.data().week1 as { lessons: unknown[] };
      assert.deepEqual(card.lessons, [{ name: "week1/a.cs" }]);
   });

   test("returns -1 for a card that is not in the file", async () => {
      seedLibrary({});
      const doc = await JsonDocument.open(JSON_URI);
      assert.equal(ensureLessonEntry(doc, "week1", "week1/a.cs"), -1);
   });
});

describe("ensureFolderEntry", () => {
   test("finds a declared folder whatever its case or spacing", async () => {
      seedLibrary({ "MyCard.md": { folders: [{ name: "Other" }, { name: " lessons / Basics " }] } });
      const doc = await JsonDocument.open(JSON_URI);
      assert.equal(ensureFolderEntry(doc, "MyCard.md", "Lessons/Basics"), 1);
   });

   test("declares a folder that was only implied", async () => {
      seedLibrary({ "MyCard.md": {} });
      const doc = await JsonDocument.open(JSON_URI);
      assert.equal(ensureFolderEntry(doc, "MyCard.md", "Lessons"), 0);
      const card = doc.data()["MyCard.md"] as { folders: unknown[] };
      assert.deepEqual(card.folders, [{ name: "Lessons" }]);
   });
});

describe("writeLessonDate", () => {
   test("lists an automatic lesson and sets its date", async () => {
      seedLibrary({ week1: {} });
      const lesson = automaticLesson("week1/a.cs");
      await writeLessonDate(lesson, "2026-11-02");
      assert.deepEqual(written().week1.lessons, [{ name: "week1/a.cs", date: "2026-11-02" }]);
   });
});

describe("writeLessonOrder", () => {
   test("lists automatic lessons in the given order", async () => {
      seedLibrary({ week1: { lessons: [{ name: "week1/a.cs", title: "A" }] } });
      await writeLessonOrder(JSON_URI, "week1", ["week1/b.cs", "week1/a.cs"]);
      assert.deepEqual(written().week1.lessons, [
         { name: "week1/b.cs", order: 1 },
         { name: "week1/a.cs", title: "A", order: 2 },
      ]);
   });

   test("keeps hidden markers that are not part of the order", async () => {
      seedLibrary({ week1: { lessons: [{ name: "week1/a.cs" }, { name: "week1/secret.cs", hidden: true }] } });
      await writeLessonOrder(JSON_URI, "week1", ["week1/a.cs"]);
      assert.deepEqual(written().week1.lessons, [
         { name: "week1/a.cs", order: 1 },
         { name: "week1/secret.cs", hidden: true },
      ]);
   });

   test("moves the named lessons into a folder and leaves the others where they are", async () => {
      seedLibrary({ "MyCard.md": { lessons: [{ name: "a.cs", folder: "Old" }, { name: "b.cs", folder: "Old" }] } });
      const move = { names: new Set(["a.cs"]), folder: "Lessons" };
      await writeLessonOrder(JSON_URI, "MyCard.md", ["a.cs", "b.cs"], move);
      assert.deepEqual(written()["MyCard.md"].lessons, [
         { name: "a.cs", folder: "Lessons", order: 1 },
         { name: "b.cs", folder: "Old", order: 2 },
      ]);
   });

   test("an empty folder in the move takes the lesson out of its folder", async () => {
      seedLibrary({ "MyCard.md": { lessons: [{ name: "a.cs", folder: "Old" }] } });
      const move = { names: new Set(["a.cs"]), folder: "" };
      await writeLessonOrder(JSON_URI, "MyCard.md", ["a.cs"], move);
      assert.deepEqual(written()["MyCard.md"].lessons, [{ name: "a.cs", order: 1 }]);
   });
});
