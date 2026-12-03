import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import * as vscode from "vscode";
import type { Card, Category, Lesson, LessonFolder, Node } from "../../src/contracts";
import { existsOnDisk, fileOf, filePathsOf, isFileRow, isFolderRow } from "../../src/features/files/targets";

const JSON_URI = vscode.Uri.file("C:/library/library.shelf");
const DAY = "2026-10-19";

interface CardShape {
   isFolder: boolean;
   exists: boolean;
}

function makeCard(name: string, shape: CardShape): Card {
   const uri = vscode.Uri.file(`C:/library/${name}`);
   return { uri, name, exists: shape.exists, isFolder: shape.isFolder, day: DAY, meta: {}, lessons: [], folders: [], jsonUri: JSON_URI, key: name };
}

function cardNode(name: string): Node {
   return { kind: "card", card: makeCard(name, { isFolder: false, exists: true }) };
}

function lessonNode(name: string, exists: boolean): Node {
   const card = makeCard("variables.md", { isFolder: false, exists: true });
   const uri = vscode.Uri.file(`C:/library/${name}`);
   const lesson: Lesson = { uri, exists, listed: true, discovered: false, folderPath: "", meta: { name }, card, day: DAY };
   return { kind: "lesson", lesson };
}

function folderNode(name: string, directory: string): Node {
   const card = makeCard("variables.md", { isFolder: false, exists: true });
   const physical = directory !== "";
   const base: LessonFolder = { name, path: name, card, meta: { name }, declared: true, physical, exists: true, folders: [], lessons: [] };
   const folder: LessonFolder = physical ? { ...base, uri: vscode.Uri.file(directory) } : base;
   return { kind: "folder", folder };
}

function categoryNode(): Node {
   const category: Category = { name: "Basics", cards: [], meta: {}, jsonUri: JSON_URI };
   return { kind: "category", category };
}

function contentsNode(): Node {
   const card: Card = { ...makeCard("Basics", { isFolder: false, exists: true }), uri: JSON_URI, categoryContents: true };
   return { kind: "card", card };
}

describe("fileOf", () => {
   test("a module and an item point at their file", () => {
      assert.deepEqual(fileOf(cardNode("loops.md")), { some: true, value: vscode.Uri.file("C:/library/loops.md") });
      assert.deepEqual(fileOf(lessonNode("for.cs", true)), { some: true, value: vscode.Uri.file("C:/library/for.cs") });
   });

   test("a folder on disk points at its directory and a virtual folder at nothing", () => {
      assert.deepEqual(fileOf(folderNode("Samples", "C:/shared/samples")), { some: true, value: vscode.Uri.file("C:/shared/samples") });
      assert.deepEqual(fileOf(folderNode("Exercises", "")), { some: false });
   });

   test("a category, a day and the holder of a category's own items have no file", () => {
      const day: Node = { kind: "day", day: { key: DAY, lessons: [] } };
      assert.deepEqual(fileOf(categoryNode()), { some: false });
      assert.deepEqual(fileOf(day), { some: false });
      assert.deepEqual(fileOf(contentsNode()), { some: false });
   });
});

describe("filePathsOf", () => {
   test("lists the paths of the rows that have a file, in order", () => {
      const nodes = [cardNode("loops.md"), categoryNode(), lessonNode("for.cs", true), folderNode("Exercises", "")];
      assert.deepEqual(filePathsOf(nodes), ["C:/library/loops.md", "C:/library/for.cs"]);
   });

   test("a file selected twice is listed once", () => {
      const nodes = [lessonNode("for.cs", true), lessonNode("for.cs", true)];
      assert.deepEqual(filePathsOf(nodes), ["C:/library/for.cs"]);
   });

   test("no rows give no paths", () => {
      assert.deepEqual(filePathsOf([]), []);
   });
});

describe("file rows", () => {
   test("only modules and items are file rows", () => {
      assert.equal(isFileRow(cardNode("loops.md")), true);
      assert.equal(isFileRow(lessonNode("for.cs", true)), true);
      assert.equal(isFileRow(categoryNode()), false);
      assert.equal(isFileRow(folderNode("Exercises", "")), false);
   });

   test("existsOnDisk follows the row", () => {
      const missingCard = makeCard("gone.md", { isFolder: false, exists: false });
      assert.equal(existsOnDisk({ kind: "card", card: missingCard }), false);
      const present = lessonNode("for.cs", true);
      const missing = lessonNode("gone.cs", false);
      assert.equal(isFileRow(present) && existsOnDisk(present), true);
      assert.equal(isFileRow(missing) && existsOnDisk(missing), false);
   });

   test("only a folder module is a folder row", () => {
      const folderCard = makeCard("week1", { isFolder: true, exists: true });
      const fileCard = makeCard("loops.md", { isFolder: false, exists: true });
      assert.equal(isFolderRow({ kind: "card", card: folderCard }), true);
      assert.equal(isFolderRow({ kind: "card", card: fileCard }), false);
   });
});
