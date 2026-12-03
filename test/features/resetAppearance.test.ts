import { strict as assert } from "node:assert";
import { afterEach, describe, test } from "node:test";
import * as vscode from "vscode";
import type { Card, Category, Lesson, LessonFolder, Node } from "../../src/contracts";
import { appearancePathOf, resetAppearanceIn } from "../../src/features/rows/resetAppearance";
import { JsonDocument } from "../../src/library/jsonDocument";
import { resetFiles, seedFile } from "../stubs/vscode";

const JSON_PATH = "C:/library/library.shelf";
const JSON_URI = vscode.Uri.file(JSON_PATH);
const CARD = "variables.md";
const DAY = "2026-10-19";

const LIBRARY = {
   $categories: {
      Basics: { icon: "folder-public", color: "blue", order: 1, row: { label: "title" }, preview: false },
      Plain: { order: 2 },
   },
   [CARD]: {
      category: "Basics",
      title: "Variables",
      icon: "$(book)",
      color: "green",
      row: { parts: ["title"] },
      preview: { code: false },
      folders: [{ name: "Exercises", color: "red", icon: "$(folder)", order: 3 }, { name: "Extras" }],
      lessons: [
         { name: "declare.cs", title: "Declaring", color: "purple", row: { label: "title" }, preview: true, dependsOn: ["other.cs"] },
         { name: "other.cs" },
      ],
   },
};

async function openLibrary(): Promise<JsonDocument> {
   const text = JSON.stringify(LIBRARY, undefined, 2);
   seedFile(JSON_PATH, text);
   return JsonDocument.open(JSON_URI);
}

function makeCard(): Card {
   const uri = vscode.Uri.file(`C:/library/${CARD}`);
   return { uri, name: CARD, exists: true, isFolder: false, day: DAY, meta: {}, lessons: [], folders: [], jsonUri: JSON_URI, key: CARD };
}

function lessonNode(name: string): Node {
   const card = makeCard();
   const uri = vscode.Uri.file(`C:/library/${name}`);
   const lesson: Lesson = { uri, exists: true, listed: true, discovered: false, folderPath: "", meta: { name }, card, day: DAY };
   return { kind: "lesson", lesson };
}

function folderNode(folderPath: string): Node {
   const card = makeCard();
   const folder: LessonFolder = { name: folderPath, path: folderPath, card, meta: { name: folderPath }, declared: true, physical: false, exists: true, folders: [], lessons: [] };
   return { kind: "folder", folder };
}

function categoryNode(name: string): Node {
   const category: Category = { name, cards: [], meta: {}, jsonUri: JSON_URI };
   return { kind: "category", category };
}

function cardEntry(doc: JsonDocument): Record<string, unknown> {
   return doc.data()[CARD] as Record<string, unknown>;
}

afterEach(() => {
   resetFiles();
});

describe("resetAppearanceIn", () => {
   test("a module loses its icon, color, row and preview and keeps everything else", async () => {
      const doc = await openLibrary();
      const cleared = resetAppearanceIn(doc, { kind: "card", card: makeCard() });
      const entry = cardEntry(doc);
      assert.equal(cleared, 4);
      assert.deepEqual(Object.keys(entry), ["category", "title", "folders", "lessons"]);
      assert.equal(entry.title, "Variables");
   });

   test("an item loses its color, row and preview and keeps its title and dependencies", async () => {
      const doc = await openLibrary();
      const cleared = resetAppearanceIn(doc, lessonNode("declare.cs"));
      const lessons = cardEntry(doc).lessons as Record<string, unknown>[];
      assert.equal(cleared, 3);
      assert.deepEqual(lessons[0], { name: "declare.cs", title: "Declaring", dependsOn: ["other.cs"] });
      assert.equal(cardEntry(doc).color, "green");
   });

   test("a folder loses its icon and color and keeps its order", async () => {
      const doc = await openLibrary();
      const cleared = resetAppearanceIn(doc, folderNode("Exercises"));
      const folders = cardEntry(doc).folders as Record<string, unknown>[];
      assert.equal(cleared, 2);
      assert.deepEqual(folders, [{ name: "Exercises", order: 3 }, { name: "Extras" }]);
   });

   test("a category loses its look, stays declared and keeps its order", async () => {
      const doc = await openLibrary();
      const cleared = resetAppearanceIn(doc, categoryNode("basics"));
      const categories = doc.data().$categories as Record<string, unknown>;
      assert.equal(cleared, 4);
      assert.deepEqual(categories.Basics, { order: 1 });
      assert.deepEqual(categories.Plain, { order: 2 });
   });

   test("a row with nothing of its own is left as it is", async () => {
      const doc = await openLibrary();
      const before = doc.textOf();
      assert.equal(resetAppearanceIn(doc, lessonNode("other.cs")), 0);
      assert.equal(resetAppearanceIn(doc, folderNode("Extras")), 0);
      assert.equal(resetAppearanceIn(doc, categoryNode("Plain")), 0);
      assert.equal(doc.textOf(), before);
   });

   test("a row the library does not list is not written", async () => {
      const doc = await openLibrary();
      const before = doc.textOf();
      assert.equal(resetAppearanceIn(doc, lessonNode("unlisted.cs")), 0);
      assert.equal(resetAppearanceIn(doc, folderNode("Undeclared")), 0);
      assert.equal(resetAppearanceIn(doc, categoryNode("Undeclared")), 0);
      assert.equal(doc.textOf(), before);
   });
});

describe("appearancePathOf", () => {
   test("points at the entry of each row kind", async () => {
      const doc = await openLibrary();
      const data = doc.data();
      assert.deepEqual(appearancePathOf(data, { kind: "card", card: makeCard() }), { some: true, value: [CARD] });
      assert.deepEqual(appearancePathOf(data, lessonNode("other.cs")), { some: true, value: [CARD, "lessons", 1] });
      assert.deepEqual(appearancePathOf(data, folderNode("extras")), { some: true, value: [CARD, "folders", 1] });
      assert.deepEqual(appearancePathOf(data, categoryNode("Plain")), { some: true, value: ["$categories", "Plain"] });
   });

   test("a day row has no entry", async () => {
      const doc = await openLibrary();
      const day: Node = { kind: "day", day: { key: DAY, lessons: [] } };
      assert.deepEqual(appearancePathOf(doc.data(), day), { some: false });
   });
});
