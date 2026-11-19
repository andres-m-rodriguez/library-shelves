import { strict as assert } from "node:assert";
import { afterEach, describe, test } from "node:test";
import * as vscode from "vscode";
import type { Card, Lesson, LessonMeta } from "../../src/contracts";
import {
   folderIndex,
   joinFolderPath,
   parentPathOf,
   removeFolderEntries,
   renameFolderEntries,
   setLessonFolder,
   validateFolderName,
} from "../../src/features/folders/folderWrites";
import { cycleWith } from "../../src/features/graph/setDependencies";
import { hideLessonEntries, removeLessonEntries } from "../../src/features/lessons/lessonWrites";
import { ensureListed } from "../../src/features/shared/lessonEntries";
import { JsonDocument } from "../../src/library/jsonDocument";
import { resetFiles, seedFile } from "../stubs/vscode";

const JSON_PATH = "C:/library/library.json";
const JSON_URI = vscode.Uri.file(JSON_PATH);
const CARD = "MyCard.md";

interface CardShape {
   lessons?: LessonMeta[];
   folders?: { name: string; path?: string }[];
}

async function openWith(card: CardShape): Promise<JsonDocument> {
   const text = JSON.stringify({ [CARD]: card }, undefined, 2);
   seedFile(JSON_PATH, text);
   return JsonDocument.open(JSON_URI);
}

function cardOf(doc: JsonDocument): CardShape {
   return doc.data()[CARD] as CardShape;
}

function makeCard(): Card {
   const uri = vscode.Uri.file(`C:/library/${CARD}`);
   return { uri, name: CARD, exists: true, isFolder: false, day: "2026-10-19", meta: {}, lessons: [], folders: [], jsonUri: JSON_URI, key: CARD };
}

function makeLesson(card: Card, meta: LessonMeta, listed = true): Lesson {
   const uri = vscode.Uri.file(`C:/library/${meta.name}`);
   const lesson: Lesson = { uri, exists: true, listed, discovered: !listed, folderPath: "", meta, card, day: "2026-10-19" };
   card.lessons.push(lesson);
   return lesson;
}

afterEach(() => {
   resetFiles();
});

describe("folder names", () => {
   test("joinFolderPath nests under a parent and normalizes the child", () => {
      assert.equal(joinFolderPath("", " Lessons "), "Lessons");
      assert.equal(joinFolderPath("Lessons", "Basics/ Intro"), "Lessons/Basics/Intro");
   });

   test("parentPathOf drops the last segment", () => {
      assert.equal(parentPathOf("Lessons/Basics"), "Lessons");
      assert.equal(parentPathOf("Lessons"), "");
   });

   test("validateFolderName accepts nesting only when asked", () => {
      assert.equal(validateFolderName("Lessons/Basics", true), "");
      assert.notEqual(validateFolderName("Lessons/Basics", false), "");
      assert.equal(validateFolderName("Lessons", false), "");
   });

   test("validateFolderName rejects empty names and characters a directory cannot have", () => {
      assert.notEqual(validateFolderName("  ", true), "");
      assert.notEqual(validateFolderName(" / ", true), "");
      assert.notEqual(validateFolderName("what?", true), "");
   });
});

describe("renameFolderEntries", () => {
   test("renames the folder, the folders nested in it and the lessons that name them", async () => {
      const doc = await openWith({
         folders: [{ name: "Lessons" }, { name: "Lessons/Basics" }, { name: "LessonsExtra" }],
         lessons: [
            { name: "a.cs", folder: "Lessons" },
            { name: "b.cs", folder: "Lessons/Basics" },
            { name: "c.cs", folder: "LessonsExtra" },
            { name: "d.cs" },
         ],
      });
      renameFolderEntries(doc, CARD, "Lessons", "Topics");
      const card = cardOf(doc);
      assert.deepEqual(card.folders, [{ name: "Topics" }, { name: "Topics/Basics" }, { name: "LessonsExtra" }]);
      assert.deepEqual(card.lessons, [
         { name: "a.cs", folder: "Topics" },
         { name: "b.cs", folder: "Topics/Basics" },
         { name: "c.cs", folder: "LessonsExtra" },
         { name: "d.cs" },
      ]);
   });

   test("renames a folder that is only implied by its lessons", async () => {
      const doc = await openWith({ lessons: [{ name: "a.cs", folder: "lessons" }] });
      renameFolderEntries(doc, CARD, "Lessons", "Topics");
      assert.deepEqual(cardOf(doc).lessons, [{ name: "a.cs", folder: "Topics" }]);
   });
});

describe("removeFolderEntries", () => {
   test("drops the folder with what is nested in it and moves its lessons to the card", async () => {
      const doc = await openWith({
         folders: [{ name: "Keep" }, { name: "Lessons" }, { name: "Lessons/Basics", path: "basics" }],
         lessons: [
            { name: "a.cs", folder: "Lessons", title: "A" },
            { name: "b.cs", folder: "Lessons/Basics" },
            { name: "c.cs", folder: "Keep" },
         ],
      });
      const moved = removeFolderEntries(doc, CARD, "Lessons");
      const card = cardOf(doc);
      assert.equal(moved, 2);
      assert.deepEqual(card.folders, [{ name: "Keep" }]);
      assert.deepEqual(card.lessons, [{ name: "a.cs", title: "A" }, { name: "b.cs" }, { name: "c.cs", folder: "Keep" }]);
   });

   test("removes the folders list when nothing is left in it", async () => {
      const doc = await openWith({ folders: [{ name: "Lessons" }], lessons: [{ name: "a.cs" }] });
      removeFolderEntries(doc, CARD, "Lessons");
      const card = cardOf(doc);
      assert.equal("folders" in card, false);
      assert.deepEqual(card.lessons, [{ name: "a.cs" }]);
   });
});

describe("setLessonFolder", () => {
   test("sets the folder, listing a lesson that was automatic", async () => {
      const doc = await openWith({ lessons: [{ name: "a.cs" }] });
      const changed = setLessonFolder(doc, CARD, ["a.cs", "week1/b.cs"], "Lessons");
      assert.equal(changed, 2);
      assert.deepEqual(cardOf(doc).lessons, [
         { name: "a.cs", folder: "Lessons" },
         { name: "week1/b.cs", folder: "Lessons" },
      ]);
   });

   test("an empty folder path takes the lesson out of its folder", async () => {
      const doc = await openWith({ lessons: [{ name: "a.cs", folder: "Lessons", title: "A" }] });
      setLessonFolder(doc, CARD, ["a.cs"], "");
      assert.deepEqual(cardOf(doc).lessons, [{ name: "a.cs", title: "A" }]);
   });

   test("folderIndex finds a declared folder and reports -1 otherwise", async () => {
      const doc = await openWith({ folders: [{ name: "Lessons" }] });
      assert.equal(folderIndex(doc.data(), CARD, "lessons"), 0);
      assert.equal(folderIndex(doc.data(), CARD, "Other"), -1);
   });
});

describe("removing lessons", () => {
   test("hideLessonEntries replaces an entry with a hidden marker and adds one for an automatic lesson", async () => {
      const doc = await openWith({ lessons: [{ name: "week1/a.cs", title: "A", order: 1 }] });
      const hidden = hideLessonEntries(doc, CARD, new Set(["week1/a.cs", "week1/b.cs"]));
      assert.equal(hidden, 2);
      assert.deepEqual(cardOf(doc).lessons, [
         { name: "week1/a.cs", hidden: true },
         { name: "week1/b.cs", hidden: true },
      ]);
   });

   test("removeLessonEntries renumbers the shown lessons and leaves hidden markers alone", async () => {
      const doc = await openWith({
         lessons: [
            { name: "a.cs", order: 1 },
            { name: "secret.cs", hidden: true },
            { name: "b.cs", order: 2 },
            { name: "c.cs", order: 3 },
         ],
      });
      const removed = removeLessonEntries(doc, CARD, new Set(["a.cs"]));
      assert.equal(removed, 1);
      assert.deepEqual(cardOf(doc).lessons, [
         { name: "secret.cs", hidden: true },
         { name: "b.cs", order: 1 },
         { name: "c.cs", order: 2 },
      ]);
   });
});

describe("ensureListed", () => {
   test("creates the entry for an automatic lesson", async () => {
      const doc = await openWith({});
      const card = makeCard();
      const lesson = makeLesson(card, { name: "week1/a.cs" }, false);
      assert.equal(ensureListed(doc, lesson), 0);
      assert.deepEqual(cardOf(doc).lessons, [{ name: "week1/a.cs" }]);
   });

   test("does not bring back a listed lesson that left the file", async () => {
      const doc = await openWith({ lessons: [{ name: "a.cs" }] });
      const card = makeCard();
      const gone = makeLesson(card, { name: "gone.cs" });
      assert.equal(ensureListed(doc, gone), -1);
      assert.deepEqual(cardOf(doc).lessons, [{ name: "a.cs" }]);
   });
});

describe("cycleWith", () => {
   test("accepts dependencies that do not lead back to the lesson", () => {
      const card = makeCard();
      const a = makeLesson(card, { name: "a.cs" });
      makeLesson(card, { name: "b.cs", dependsOn: ["c.cs"] });
      makeLesson(card, { name: "c.cs" });
      assert.equal(cycleWith(card.lessons, a, ["b.cs"]).some, false);
   });

   test("reports the circle a new dependency would close", () => {
      const card = makeCard();
      const a = makeLesson(card, { name: "a.cs" });
      makeLesson(card, { name: "b.cs", dependsOn: ["c.cs"] });
      makeLesson(card, { name: "c.cs", dependsOn: ["a.cs"] });
      const cycle = cycleWith(card.lessons, a, ["b.cs"]);
      assert.deepEqual(cycle, { some: true, value: ["a.cs", "b.cs", "c.cs", "a.cs"] });
   });

   test("the chosen list replaces what the lesson depended on before", () => {
      const card = makeCard();
      const a = makeLesson(card, { name: "a.cs", dependsOn: ["b.cs"] });
      makeLesson(card, { name: "b.cs", dependsOn: ["a.cs"] });
      assert.equal(cycleWith(card.lessons, a, []).some, false);
   });

   test("a lesson cannot depend on itself", () => {
      const card = makeCard();
      const a = makeLesson(card, { name: "a.cs" });
      assert.equal(cycleWith(card.lessons, a, ["a.cs"]).some, true);
   });
});
