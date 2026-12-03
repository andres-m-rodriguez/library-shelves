import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import * as vscode from "vscode";
import type { Card, Lesson, LessonFolder } from "../../src/contracts";
import { missingCount, problemSummary } from "../../src/features/categories/problemSummary";

const JSON_URI = vscode.Uri.file("C:/library/library.shelf");
const DAY = "2026-10-19";

function makeCard(name: string, exists: boolean): Card {
   const uri = vscode.Uri.file(`C:/library/${name}`);
   return { uri, name, exists, isFolder: false, day: DAY, meta: {}, lessons: [], folders: [], jsonUri: JSON_URI, key: name };
}

function addLesson(card: Card, name: string, exists: boolean): void {
   const uri = vscode.Uri.file(`C:/library/${name}`);
   const lesson: Lesson = { uri, exists, listed: true, discovered: false, folderPath: "", meta: { name }, card, day: DAY };
   card.lessons.push(lesson);
}

function makeFolder(card: Card, name: string, physical: boolean, exists: boolean): LessonFolder {
   return { name, path: name, card, meta: { name }, declared: true, physical, exists, folders: [], lessons: [] };
}

describe("problemSummary", () => {
   test("nothing wrong gives no summary", () => {
      assert.deepEqual(problemSummary({ undeclared: 0, missing: 0 }), { some: false });
   });

   test("one undeclared category reads in the singular", () => {
      assert.deepEqual(problemSummary({ undeclared: 1, missing: 0 }), { some: true, value: "1 category is not declared in $categories." });
   });

   test("missing files read in the plural", () => {
      assert.deepEqual(problemSummary({ undeclared: 0, missing: 3 }), { some: true, value: "3 listed files or folders do not exist on disk." });
   });

   test("both kinds are joined in one sentence", () => {
      const summary = problemSummary({ undeclared: 2, missing: 1 });
      assert.deepEqual(summary, { some: true, value: "2 categories are not declared in $categories, and 1 listed file or folder does not exist on disk." });
   });
});

describe("missingCount", () => {
   test("counts missing modules, items and folders on disk", () => {
      const present = makeCard("variables.md", true);
      addLesson(present, "declare.cs", true);
      addLesson(present, "gone.cs", false);
      const nested = makeFolder(present, "Samples/Gone", true, false);
      const samples = makeFolder(present, "Samples", true, true);
      samples.folders.push(nested);
      const virtual = makeFolder(present, "Exercises", false, false);
      present.folders.push(samples, virtual);
      const gone = makeCard("gone.md", false);
      assert.equal(missingCount([present, gone]), 3);
   });

   test("the holder of a category's own items is not a file", () => {
      const holder: Card = { ...makeCard("Basics", false), categoryContents: true };
      assert.equal(missingCount([holder]), 0);
   });

   test("a library where everything exists has nothing missing", () => {
      const card = makeCard("variables.md", true);
      addLesson(card, "declare.cs", true);
      assert.equal(missingCount([card]), 0);
   });
});
