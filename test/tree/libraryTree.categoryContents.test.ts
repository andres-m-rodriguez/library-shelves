import { strict as assert } from "node:assert";
import { afterEach, describe, test } from "node:test";
import * as vscode from "vscode";
import { TREE_MIME, type Category, type DragRef, type Node } from "../../src/contracts";
import { JsonDocument } from "../../src/library/jsonDocument";
import { ensureFolderEntry, ensureLessonEntry } from "../../src/library/writes";
import { LibraryTree } from "../../src/tree/libraryTree";
import { fileText, resetFiles, seedFile } from "../stubs/vscode";

const ROOT = "C:/library";
const JSON_PATH = `${ROOT}/library.json`;
const JSON_URI = vscode.Uri.file(JSON_PATH);
const HOLDER = "$contents:Basics";

const LIBRARY = {
   $categories: { Basics: {}, Empty: {} },
   [HOLDER]: {
      category: "Basics",
      lessons: [{ name: "intro.cs" }, { name: "deep.cs", folder: "Extras" }],
      folders: [{ name: "Extras" }],
   },
};

interface WrittenCard {
   category?: string;
   lessons?: { name: string; order?: number }[];
   folders?: { name: string }[];
}

async function load(library: unknown = LIBRARY): Promise<LibraryTree> {
   const text = JSON.stringify(library, undefined, 2);
   seedFile(JSON_PATH, text);
   seedFile(`${ROOT}/intro.cs`, "code");
   seedFile(`${ROOT}/deep.cs`, "code");
   const tree = new LibraryTree();
   await tree.load();
   return tree;
}

function categoryNamed(tree: LibraryTree, name: string): Category {
   const category = tree.categories.find((candidate) => candidate.name === name);
   assert.ok(category, `expected a category named ${name}`);
   return category;
}

function describeNode(node: Node): string {
   switch (node.kind) {
      case "category":
         return `category ${node.category.name}`;
      case "card":
         return `card ${node.card.name}`;
      case "folder":
         return `folder ${node.folder.path}`;
      case "lesson":
         return `lesson ${node.lesson.meta.name}`;
      case "day":
         return `day ${node.day.key}`;
   }
}

function transferOf(refs: DragRef[]): vscode.DataTransfer {
   const transfer = { get: (mime: string) => (mime === TREE_MIME ? { value: refs } : undefined) };
   return transfer as unknown as vscode.DataTransfer;
}

function written(): Record<string, WrittenCard> {
   const text = fileText(JSON_PATH);
   assert.ok(text !== undefined);
   return JSON.parse(text) as Record<string, WrittenCard>;
}

afterEach(() => {
   resetFiles();
});

describe("LibraryTree category contents", () => {
   test("a category shows its own folders and lessons without a card around them", async () => {
      const tree = await load();
      const basics = categoryNamed(tree, "Basics");
      const children = tree.getChildren({ kind: "category", category: basics });
      assert.deepEqual(children.map(describeNode), ["folder Extras", "lesson intro.cs"]);
      assert.deepEqual(basics.cards, []);
      assert.deepEqual(tree.uncategorized, []);
   });

   test("a lesson in a folder of the category sits inside that folder", async () => {
      const tree = await load();
      const basics = categoryNamed(tree, "Basics");
      const [folder] = tree.getChildren({ kind: "category", category: basics });
      const inside = tree.getChildren(folder);
      assert.deepEqual(inside.map(describeNode), ["lesson deep.cs"]);
   });

   test("the category is taken from the key when the entry does not name one", async () => {
      const tree = await load({ [HOLDER]: { lessons: [{ name: "intro.cs" }] } });
      const basics = categoryNamed(tree, "Basics");
      const children = tree.getChildren({ kind: "category", category: basics });
      assert.deepEqual(children.map(describeNode), ["lesson intro.cs"]);
   });

   test("the alphabetical view lists them by name and never shows the entry as a card", async () => {
      const tree = await load();
      tree.mode = "alphabetical";
      const roots = tree.getChildren();
      assert.deepEqual(roots.map(describeNode), ["folder Extras", "lesson intro.cs"]);
   });

   test("the day view includes lessons that sit directly under a category", async () => {
      const tree = await load();
      const names = tree.days.flatMap((day) => day.lessons.map((lesson) => lesson.meta.name));
      assert.deepEqual(names.sort(), ["deep.cs", "intro.cs"]);
   });

   test("a category with nothing of its own still has a place to put lessons", async () => {
      const tree = await load();
      const empty = categoryNamed(tree, "Empty");
      assert.ok(empty.contents);
      assert.equal(empty.contents.key, "$contents:Empty");
      assert.deepEqual(tree.getChildren({ kind: "category", category: empty }), []);
   });

   test("dropping a lesson on a category moves it there and writes the entry", async () => {
      const tree = await load();
      const empty = categoryNamed(tree, "Empty");
      const ref: DragRef = { kind: "lesson", json: JSON_PATH, cardKey: HOLDER, name: "intro.cs" };
      await tree.handleDrop({ kind: "category", category: empty }, transferOf([ref]));
      const data = written();
      assert.deepEqual(data["$contents:Empty"], { category: "Empty", lessons: [{ name: "intro.cs", order: 1 }] });
      const left = data[HOLDER].lessons;
      assert.ok(left);
      assert.deepEqual(left.map((lesson) => lesson.name), ["deep.cs"]);
   });
});

describe("writes on category contents", () => {
   test("listing a lesson creates the entry with its category", async () => {
      seedFile(JSON_PATH, "{}");
      const doc = await JsonDocument.open(JSON_URI);
      assert.equal(ensureLessonEntry(doc, HOLDER, "intro.cs"), 0);
      assert.deepEqual(doc.data()[HOLDER], { category: "Basics", lessons: [{ name: "intro.cs" }] });
   });

   test("declaring a folder creates the entry with its category", async () => {
      seedFile(JSON_PATH, "{}");
      const doc = await JsonDocument.open(JSON_URI);
      assert.equal(ensureFolderEntry(doc, HOLDER, "Extras"), 0);
      assert.deepEqual(doc.data()[HOLDER], { category: "Basics", folders: [{ name: "Extras" }] });
   });

   test("a card that is not listed is still left alone", async () => {
      seedFile(JSON_PATH, "{}");
      const doc = await JsonDocument.open(JSON_URI);
      assert.equal(ensureLessonEntry(doc, "missing.md", "intro.cs"), -1);
      assert.equal(doc.textOf(), "{}");
   });
});
