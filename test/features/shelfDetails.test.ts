import { strict as assert } from "node:assert";
import { afterEach, describe, test } from "node:test";
import * as vscode from "vscode";
import type { Card, CardMeta, Lesson, LessonMeta } from "../../src/contracts";
import { applyCardPatch, applyLessonPatch, moveCardEntry } from "../../src/features/shelf/detailsEdits";
import { JsonDocument } from "../../src/library/jsonDocument";
import { none, some } from "../../src/option";
import { resetFiles, seedFile } from "../stubs/vscode";

const JSON_PATH = "C:/library/library.shelf";
const JSON_URI = vscode.Uri.file(JSON_PATH);
const CARD = "If.md";

async function openWith(cards: Record<string, CardMeta>): Promise<JsonDocument> {
   const text = JSON.stringify(cards, undefined, 2);
   seedFile(JSON_PATH, text);
   return JsonDocument.open(JSON_URI);
}

function cardOf(doc: JsonDocument, key = CARD): CardMeta {
   return doc.data()[key] as CardMeta;
}

function makeLesson(meta: LessonMeta, listed = true): Lesson {
   const uri = vscode.Uri.file(`C:/library/${CARD}`);
   const card: Card = { uri, name: CARD, exists: true, isFolder: false, day: "2026-10-19", meta: {}, lessons: [], folders: [], jsonUri: JSON_URI, key: CARD };
   const lessonUri = vscode.Uri.file(`C:/library/${meta.name}`);
   const lesson: Lesson = { uri: lessonUri, exists: true, listed, discovered: !listed, folderPath: "", meta, card, day: "2026-10-19" };
   card.lessons.push(lesson);
   return lesson;
}

afterEach(() => {
   resetFiles();
});

describe("applyCardPatch", () => {
   test("writes the fields the patch names and leaves the rest alone", async () => {
      const doc = await openWith({ [CARD]: { title: "Old", description: "Kept", order: 2 } });
      const found = applyCardPatch(doc, CARD, { title: "If and else", color: "blue", icon: "book" });
      assert.equal(found, true);
      assert.deepEqual(cardOf(doc), { title: "If and else", description: "Kept", order: 2, color: "blue", icon: "$(book)" });
   });

   test("an empty value removes the field", async () => {
      const doc = await openWith({ [CARD]: { title: "Old", description: "Gone", color: "red", icon: "$(star)", order: 1 } });
      applyCardPatch(doc, CARD, { title: "", description: "", color: "", icon: "" });
      assert.deepEqual(cardOf(doc), { order: 1 });
   });

   test("removing the only field leaves an empty entry, not a missing module", async () => {
      const doc = await openWith({ [CARD]: { title: "Old" } });
      applyCardPatch(doc, CARD, { title: "" });
      assert.deepEqual(cardOf(doc), {});
   });

   test("does not create a module the library does not list", async () => {
      const doc = await openWith({ [CARD]: {} });
      const before = doc.textOf();
      assert.equal(applyCardPatch(doc, "Gone.md", { title: "x" }), false);
      assert.equal(applyCardPatch(doc, "$categories", { title: "x" }), false);
      assert.equal(doc.textOf(), before);
   });

   test("the category in a patch is not written here", async () => {
      const doc = await openWith({ [CARD]: { category: "Basics" } });
      applyCardPatch(doc, CARD, { category: "Other", title: "x" });
      assert.deepEqual(cardOf(doc), { category: "Basics", title: "x" });
   });
});

describe("reserved keys", () => {
   const reserved = ["$categories", "$background", "$graph", "$fileTypes", "$schema", "$contents:Basics", "__proto__"];

   test("a patch or a move never writes into a block the library keeps for itself", async () => {
      const entries = {
         [CARD]: { category: "Basics", order: 1 },
         $categories: { Basics: {} },
         $background: { image: "wall.png" },
         $graph: { direction: "down" },
         $fileTypes: { ".cs": {} },
         "$contents:Basics": { category: "Basics", lessons: [] },
      };
      const doc = await openWith(entries as never);
      const before = doc.textOf();
      for (const key of reserved) {
         assert.equal(applyCardPatch(doc, key, { title: "T", color: "red" }), false, key);
         assert.equal(moveCardEntry(doc, key, none), false, key);
      }
      assert.equal(doc.textOf(), before);
   });
});

describe("moveCardEntry", () => {
   test("moves the module to the end of the other category", async () => {
      const doc = await openWith({
         [CARD]: { category: "Basics", order: 1 },
         "Loops.md": { category: "Flow", order: 4 },
         "While.md": { category: "Flow", order: 2 },
      });
      const moved = moveCardEntry(doc, CARD, some("Flow"));
      assert.equal(moved, true);
      assert.deepEqual(cardOf(doc), { category: "Flow", order: 5 });
   });

   test("no category takes the module off its shelf", async () => {
      const doc = await openWith({ [CARD]: { category: "Basics", order: 3 }, "Loose.md": { order: 1 } });
      moveCardEntry(doc, CARD, none);
      assert.deepEqual(cardOf(doc), { order: 2 });
   });

   test("leaves a module alone when it is already there or is not listed", async () => {
      const doc = await openWith({ [CARD]: { category: "Basics", order: 3 } });
      const before = doc.textOf();
      assert.equal(moveCardEntry(doc, CARD, some(" basics ")), false);
      assert.equal(moveCardEntry(doc, "Gone.md", some("Basics")), false);
      assert.equal(doc.textOf(), before);
   });
});

describe("applyLessonPatch", () => {
   test("writes title, description and color on the item entry", async () => {
      const doc = await openWith({ [CARD]: { lessons: [{ name: "a.cs" }, { name: "b.cs", title: "Old", dependsOn: ["a.cs"] }] } });
      const lesson = makeLesson({ name: "b.cs", title: "Old" });
      const found = applyLessonPatch(doc, lesson, { title: "Second", description: "After the first", color: "green" });
      assert.equal(found, true);
      assert.deepEqual(cardOf(doc).lessons, [
         { name: "a.cs" },
         { name: "b.cs", title: "Second", dependsOn: ["a.cs"], description: "After the first", color: "green" },
      ]);
   });

   test("an empty value removes the field", async () => {
      const doc = await openWith({ [CARD]: { lessons: [{ name: "a.cs", title: "Old", color: "red", order: 1 }] } });
      const lesson = makeLesson({ name: "a.cs", title: "Old" });
      applyLessonPatch(doc, lesson, { title: "", color: "" });
      assert.deepEqual(cardOf(doc).lessons, [{ name: "a.cs", order: 1 }]);
   });

   test("lists an item that was found automatically", async () => {
      const doc = await openWith({ [CARD]: {} });
      const lesson = makeLesson({ name: "week1/a.cs" }, false);
      applyLessonPatch(doc, lesson, { title: "First" });
      assert.deepEqual(cardOf(doc).lessons, [{ name: "week1/a.cs", title: "First" }]);
   });

   test("does not bring back an item that left the library", async () => {
      const doc = await openWith({ [CARD]: { lessons: [{ name: "a.cs" }] } });
      const gone = makeLesson({ name: "gone.cs" });
      assert.equal(applyLessonPatch(doc, gone, { title: "x" }), false);
      assert.deepEqual(cardOf(doc).lessons, [{ name: "a.cs" }]);
   });
});
