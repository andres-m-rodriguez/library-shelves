import { strict as assert } from "node:assert";
import { afterEach, describe, test } from "node:test";
import * as vscode from "vscode";
import { TREE_MIME, type Card, type CardMeta, type LessonFolder, type Node } from "../../src/contracts";
import { allFolders } from "../../src/library/cardContents";
import { LibraryTree } from "../../src/tree/libraryTree";
import { fileText, resetFiles, seedFile } from "../stubs/vscode";

const ROOT = "C:/library";
const JSON_PATH = `${ROOT}/library.json`;
const BASICS = "$contents:Basics";
const OUTSIDE = "$contents:";

const LIBRARY = {
   $categories: { Basics: { order: 1 }, Other: { order: 2 } },
   [BASICS]: {
      category: "Basics",
      folders: [{ name: "Extras", color: "blue" }, { name: "Extras/Deep" }, { name: "Plain" }],
      lessons: [{ name: "intro.cs" }, { name: "one.cs", folder: "Extras" }, { name: "two.cs", folder: "Extras/Deep", title: "Two" }],
   },
   "notes.md": {
      category: "Other",
      folders: [{ name: "Samples", path: "samples" }],
      lessons: [{ name: "note.cs" }],
   },
};

async function load(library: unknown = LIBRARY): Promise<LibraryTree> {
   const text = JSON.stringify(library, undefined, 2);
   seedFile(JSON_PATH, text);
   for (const name of ["notes.md", "intro.cs", "one.cs", "two.cs", "note.cs", "samples/disk.cs"]) {
      seedFile(`${ROOT}/${name}`, "code");
   }
   const tree = new LibraryTree();
   await tree.load();
   return tree;
}

function cardAt(tree: LibraryTree, key: string): Card {
   const card = tree.cards.find((candidate) => candidate.key === key);
   assert.ok(card, `expected ${key}`);
   return card;
}

function folderAt(tree: LibraryTree, key: string, folderPath: string): LessonFolder {
   const folders = allFolders(cardAt(tree, key));
   const folder = folders.find((candidate) => candidate.path === folderPath);
   assert.ok(folder, `expected a folder at ${folderPath}`);
   return folder;
}

function folderNode(tree: LibraryTree, key: string, folderPath: string): Node {
   const folder = folderAt(tree, key, folderPath);
   return { kind: "folder", folder };
}

function lessonNode(tree: LibraryTree, key: string, name: string): Node {
   const lesson = cardAt(tree, key).lessons.find((candidate) => candidate.meta.name === name);
   assert.ok(lesson, `expected an item ${name}`);
   return { kind: "lesson", lesson };
}

function categoryNode(tree: LibraryTree, name: string): Node {
   const category = tree.categories.find((candidate) => candidate.name === name);
   assert.ok(category);
   return { kind: "category", category };
}

async function drag(tree: LibraryTree, sources: Node[], target: Node | undefined): Promise<void> {
   const items = new Map<string, vscode.DataTransferItem>();
   const transfer = {
      get: (mime: string) => items.get(mime),
      set: (mime: string, item: vscode.DataTransferItem) => items.set(mime, item),
   } as unknown as vscode.DataTransfer;
   tree.handleDrag(sources, transfer);
   assert.ok(items.has(TREE_MIME), "expected the rows to be draggable");
   await tree.handleDrop(target, transfer);
   await tree.load();
}

function written(): Record<string, CardMeta> {
   const text = fileText(JSON_PATH);
   assert.ok(text !== undefined);
   return JSON.parse(text) as Record<string, CardMeta>;
}

afterEach(() => {
   resetFiles();
});

describe("LibraryTree moving folders", () => {
   test("a virtual folder moves to a module with everything in it", async () => {
      const tree = await load();
      await drag(tree, [folderNode(tree, BASICS, "Extras")], { kind: "card", card: cardAt(tree, "notes.md") });
      const data = written();
      assert.deepEqual(data["notes.md"].folders, [{ name: "Samples", path: "samples" }, { name: "Extras", color: "blue" }, { name: "Extras/Deep" }]);
      assert.deepEqual(data["notes.md"].lessons, [{ name: "note.cs" }, { name: "one.cs", folder: "Extras" }, { name: "two.cs", folder: "Extras/Deep", title: "Two" }]);
      assert.deepEqual(data[BASICS].folders, [{ name: "Plain" }]);
      assert.deepEqual(data[BASICS].lessons, [{ name: "intro.cs" }]);
   });

   test("a virtual folder moves to another category", async () => {
      const tree = await load();
      await drag(tree, [folderNode(tree, BASICS, "Extras")], categoryNode(tree, "Other"));
      assert.equal(folderAt(tree, "$contents:Other", "Extras/Deep").lessons.length, 1);
   });

   test("a virtual folder dropped on empty space leaves its category and shows at the top level", async () => {
      const tree = await load();
      await drag(tree, [folderNode(tree, BASICS, "Extras")], undefined);
      const roots = tree.getChildren().map((node) => node.kind);
      assert.deepEqual(roots, ["category", "category", "folder"]);
      assert.equal("category" in written()[OUTSIDE], false);
      await drag(tree, [folderNode(tree, OUTSIDE, "Extras")], categoryNode(tree, "Basics"));
      assert.equal(folderAt(tree, BASICS, "Extras").lessons.length, 1);
   });

   test("a folder nests in another folder and comes back out", async () => {
      const tree = await load();
      await drag(tree, [folderNode(tree, BASICS, "Extras")], folderNode(tree, BASICS, "Plain"));
      assert.equal(folderAt(tree, BASICS, "Plain/Extras/Deep").lessons.length, 1);
      await drag(tree, [folderNode(tree, BASICS, "Plain/Extras")], categoryNode(tree, "Basics"));
      assert.equal(folderAt(tree, BASICS, "Extras/Deep").lessons.length, 1);
   });

   test("a folder dropped inside itself or onto a taken name changes nothing", async () => {
      const library = { ...LIBRARY, "notes.md": { category: "Other", folders: [{ name: "extras" }] } };
      const tree = await load(library);
      const before = fileText(JSON_PATH);
      await drag(tree, [folderNode(tree, BASICS, "Extras")], folderNode(tree, BASICS, "Extras/Deep"));
      await drag(tree, [folderNode(tree, BASICS, "Extras")], { kind: "card", card: cardAt(tree, "notes.md") });
      assert.equal(fileText(JSON_PATH), before);
   });

   test("an undeclared parent stays when its only folder moves out", async () => {
      const tree = await load({ "notes.md": { folders: [{ name: "A/B" }] } });
      await drag(tree, [folderNode(tree, "notes.md", "A/B")], { kind: "card", card: cardAt(tree, "notes.md") });
      const paths = allFolders(cardAt(tree, "notes.md")).map((folder) => folder.path);
      assert.deepEqual(paths, ["A", "B"]);
   });

   test("a declared folder on disk moves with its files", async () => {
      const tree = await load();
      await drag(tree, [folderNode(tree, "notes.md", "Samples")], categoryNode(tree, "Basics"));
      assert.equal(folderAt(tree, BASICS, "Samples").lessons.length, 1);
      assert.deepEqual(cardAt(tree, "notes.md").folders, []);
   });

   test("a folder, an item inside it and a loose item move together without losing any", async () => {
      const tree = await load();
      const sources = [folderNode(tree, BASICS, "Extras"), lessonNode(tree, BASICS, "one.cs"), lessonNode(tree, BASICS, "intro.cs")];
      await drag(tree, sources, { kind: "card", card: cardAt(tree, "notes.md") });
      const names = cardAt(tree, "notes.md").lessons.map((lesson) => lesson.meta.name);
      assert.deepEqual(names.sort(), ["intro.cs", "note.cs", "one.cs", "samples/disk.cs", "two.cs"]);
      assert.equal(folderAt(tree, "notes.md", "Extras").lessons[0].meta.name, "one.cs");
   });
});

describe("LibraryTree moving everything else outside", () => {
   test("a module dropped on empty space leaves its category", async () => {
      const tree = await load();
      await drag(tree, [{ kind: "card", card: cardAt(tree, "notes.md") }], undefined);
      assert.equal(tree.uncategorized[0].key, "notes.md");
   });

   test("an item dropped on empty space shows at the top level", async () => {
      const tree = await load();
      await drag(tree, [lessonNode(tree, BASICS, "one.cs")], undefined);
      const last = tree.getChildren().at(-1);
      assert.ok(last && last.kind === "lesson");
      assert.equal(last.lesson.meta.name, "one.cs");
   });

   test("a category dropped on empty space goes last", async () => {
      const tree = await load();
      await drag(tree, [categoryNode(tree, "Basics")], undefined);
      assert.deepEqual(tree.categories.map((category) => category.name), ["Other", "Basics"]);
   });

   test("an item on disk leaves its folder for the module and can go back", async () => {
      const tree = await load();
      const name = "samples/disk.cs";
      await drag(tree, [lessonNode(tree, "notes.md", name)], { kind: "card", card: cardAt(tree, "notes.md") });
      assert.equal(folderAt(tree, "notes.md", "Samples").lessons.length, 0);
      await drag(tree, [lessonNode(tree, "notes.md", name)], folderNode(tree, "notes.md", "Samples"));
      assert.equal(folderAt(tree, "notes.md", "Samples").lessons.length, 1);
   });

   test("nothing leaves its category from the alphabetical view", async () => {
      const tree = await load();
      const before = fileText(JSON_PATH);
      tree.mode = "alphabetical";
      await drag(tree, [{ kind: "card", card: cardAt(tree, "notes.md") }], undefined);
      assert.equal(fileText(JSON_PATH), before);
   });
});
