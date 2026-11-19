import { strict as assert } from "node:assert";
import { afterEach, describe, test } from "node:test";
import * as vscode from "vscode";
import { TREE_MIME, type Card, type CardMeta, type DragRef, type LessonFolder, type Node } from "../../src/contracts";
import { buildPredicate } from "../../src/features/filter/predicate";
import { allFolders, buildCardContents } from "../../src/library/cardContents";
import { FULL_PREVIEW } from "../../src/library/preview";
import { HoverCards } from "../../src/tree/hoverCards";
import { LibraryTree } from "../../src/tree/libraryTree";
import { nodeId } from "../../src/tree/nodeId";
import { fileText, resetFiles, seedFile } from "../stubs/vscode";

const ROOT = "C:/library";
const JSON_PATH = `${ROOT}/library.json`;
const CARD = "MyCard.md";

const META: CardMeta = {
   folders: [{ name: "Lessons", description: "the basics" }, { name: "Samples", path: "shared/samples" }, { name: "Gone", path: "nowhere" }],
   lessons: [
      { name: "a.cs" },
      { name: "b.cs", folder: "Lessons", dependsOn: ["a.cs", "lost.cs"] },
      { name: "c.cs", folder: "Lessons/Deep" },
   ],
};

interface Loaded {
   tree: LibraryTree;
   card: Card;
}

interface WrittenLesson {
   name: string;
   folder?: string;
   order?: number;
}

async function load(): Promise<Loaded> {
   const text = JSON.stringify({ [CARD]: META }, undefined, 2);
   seedFile(JSON_PATH, text);
   seedFile(`${ROOT}/${CARD}`, "card");
   seedFile(`${ROOT}/a.cs`, "code");
   seedFile(`${ROOT}/b.cs`, "code");
   seedFile(`${ROOT}/c.cs`, "code");
   seedFile(`${ROOT}/shared/samples/one.cs`, "code");
   const uri = vscode.Uri.file(`${ROOT}/${CARD}`);
   const jsonUri = vscode.Uri.file(JSON_PATH);
   const card: Card = { uri, name: CARD, exists: true, isFolder: false, day: "2026-10-19", meta: META, lessons: [], folders: [], jsonUri, key: CARD };
   await buildCardContents(card, { cards: new Set<string>(), listed: new Set<string>() });
   const tree = new LibraryTree();
   tree.fileTypes.set(JSON_PATH, {});
   tree.cards = [card];
   tree.uncategorized = [card];
   return { tree, card };
}

function folderAt(card: Card, folderPath: string): LessonFolder {
   const folder = allFolders(card).find((candidate) => candidate.path === folderPath);
   assert.ok(folder, `expected a folder at ${folderPath}`);
   return folder;
}

function folderNode(card: Card, folderPath: string): Node {
   return { kind: "folder", folder: folderAt(card, folderPath) };
}

function labelsOf(tree: LibraryTree, nodes: Node[]): string[] {
   return nodes.map((node) => {
      const item = tree.getTreeItem(node);
      const label = item.label;
      const text = typeof label === "string" ? label : "";
      return `${node.kind}:${text || nodeId(node).split(":").pop()}`;
   });
}

function transferOf(refs: DragRef[]): vscode.DataTransfer {
   const transfer = { get: (mime: string) => (mime === TREE_MIME ? { value: refs } : undefined) };
   return transfer as unknown as vscode.DataTransfer;
}

function lessonRef(name: string): DragRef {
   return { kind: "lesson", json: JSON_PATH, cardKey: CARD, name };
}

function writtenLessons(): WrittenLesson[] {
   const text = fileText(JSON_PATH);
   assert.ok(text !== undefined);
   const parsed = JSON.parse(text) as Record<string, { lessons: WrittenLesson[] }>;
   return parsed[CARD].lessons;
}

afterEach(() => {
   resetFiles();
});

describe("LibraryTree folders in the tree", () => {
   test("a card shows its folders first, then the lessons that are in no folder", async () => {
      const { tree, card } = await load();
      const children = tree.getChildren({ kind: "card", card });
      assert.deepEqual(labelsOf(tree, children), ["folder:Gone", "folder:Lessons", "folder:Samples", "lesson:a.cs"]);
   });

   test("a folder shows its nested folders, then its lessons", async () => {
      const { tree, card } = await load();
      const children = tree.getChildren(folderNode(card, "Lessons"));
      assert.deepEqual(labelsOf(tree, children), ["folder:Deep", "lesson:b.cs"]);
   });

   test("a folder on disk shows the files inside it", async () => {
      const { tree, card } = await load();
      const children = tree.getChildren(folderNode(card, "Samples"));
      assert.deepEqual(labelsOf(tree, children), ["lesson:shared/samples/one.cs"]);
   });

   test("the flat lesson list of the card still holds every lesson", async () => {
      const { card } = await load();
      const names = card.lessons.map((lesson) => lesson.meta.name);
      assert.deepEqual(names, ["a.cs", "b.cs", "c.cs", "shared/samples/one.cs"]);
   });

   test("a filter keeps a folder whose lesson matches", async () => {
      const { tree, card } = await load();
      tree.filter = (node) => node.kind === "lesson" && node.lesson.meta.name === "c.cs";
      const children = tree.getChildren({ kind: "card", card });
      assert.deepEqual(labelsOf(tree, children), ["folder:Lessons"]);
   });

   test("folder ids are unique per card and path", async () => {
      const { card } = await load();
      const ids = allFolders(card).map((folder) => nodeId({ kind: "folder", folder }));
      assert.equal(new Set(ids).size, ids.length);
      assert.ok(ids.every((id) => id.startsWith("folder:")));
   });
});

describe("LibraryTree.getTreeItem for folders", () => {
   test("a virtual folder counts the lessons below it and says it is virtual", async () => {
      const { tree, card } = await load();
      const item = tree.getTreeItem(folderNode(card, "Lessons"));
      assert.equal(item.label, "Lessons");
      assert.equal(item.contextValue, "folderVirtual");
      assert.equal(item.description, "2 lessons · virtual · the basics");
      assert.equal(item.command, undefined);
      assert.equal(item.collapsibleState, vscode.TreeItemCollapsibleState.Expanded);
   });

   test("a folder on disk has the folder icon and reveals itself when clicked", async () => {
      const { tree, card } = await load();
      const folder = folderAt(card, "Samples");
      const item = tree.getTreeItem({ kind: "folder", folder });
      const command = item.command as { command: string; arguments: unknown[] };
      assert.equal(item.iconPath, vscode.ThemeIcon.Folder);
      assert.equal(item.contextValue, "folderPhysical");
      assert.equal(item.description, "1 lesson · on disk");
      assert.equal(command.command, "revealInExplorer");
      assert.deepEqual(command.arguments, [folder.uri]);
   });

   test("a folder whose directory is gone says missing", async () => {
      const { tree, card } = await load();
      const item = tree.getTreeItem(folderNode(card, "Gone"));
      assert.equal(item.description, "0 lessons · missing");
      assert.equal(item.tooltip, "The library lists this folder, but the directory does not exist");
   });

   test("a lesson that is not listed still gets a normal row", async () => {
      const { tree, card } = await load();
      const lesson = folderAt(card, "Samples").lessons[0];
      const item = tree.getTreeItem({ kind: "lesson", lesson });
      assert.equal(item.contextValue, "lesson");
      assert.notEqual(item.description, "missing");
   });
});

describe("LibraryTree.handleDrop with folders", () => {
   test("dropping a lesson on a virtual folder moves it there", async () => {
      const { tree, card } = await load();
      await tree.handleDrop(folderNode(card, "Lessons"), transferOf([lessonRef("a.cs")]));
      const moved = writtenLessons().find((lesson) => lesson.name === "a.cs");
      const stayed = writtenLessons().find((lesson) => lesson.name === "c.cs");
      assert.equal(moved?.folder, "Lessons");
      assert.equal(stayed?.folder, "Lessons/Deep");
   });

   test("dropping a lesson on the card takes it out of its folder", async () => {
      const { tree, card } = await load();
      await tree.handleDrop({ kind: "card", card }, transferOf([lessonRef("b.cs")]));
      const moved = writtenLessons().find((lesson) => lesson.name === "b.cs");
      assert.ok(moved);
      assert.equal("folder" in moved, false);
   });

   test("dropping a lesson on a lesson in another folder joins that folder at that place", async () => {
      const { tree, card } = await load();
      const target = folderAt(card, "Lessons").lessons[0];
      await tree.handleDrop({ kind: "lesson", lesson: target }, transferOf([lessonRef("a.cs")]));
      const lessons = writtenLessons();
      const moved = lessons.find((lesson) => lesson.name === "a.cs");
      const anchor = lessons.find((lesson) => lesson.name === "b.cs");
      assert.equal(moved?.folder, "Lessons");
      assert.equal(moved?.order, (anchor?.order ?? 0) + 1);
   });

   test("dropping a lesson on a folder on disk changes nothing", async () => {
      const { tree, card } = await load();
      const before = fileText(JSON_PATH);
      await tree.handleDrop(folderNode(card, "Samples"), transferOf([lessonRef("a.cs")]));
      assert.equal(fileText(JSON_PATH), before);
   });

   test("reordering inside a folder on disk lists its files without a folder value", async () => {
      const { tree, card } = await load();
      const target = folderAt(card, "Samples").lessons[0];
      await tree.handleDrop(folderNode(card, "Samples"), transferOf([lessonRef(target.meta.name)]));
      const listed = writtenLessons().find((lesson) => lesson.name === "shared/samples/one.cs");
      assert.ok(listed);
      assert.equal("folder" in listed, false);
   });
});

describe("LibraryTree.watchesPath", () => {
   test("watches files in a folder on disk and nothing else", async () => {
      const { tree } = await load();
      assert.equal(tree.watchesPath(vscode.Uri.file(`${ROOT}/shared/samples/new.cs`)), true);
      assert.equal(tree.watchesPath(vscode.Uri.file(`${ROOT}/shared/other/new.cs`)), false);
      assert.equal(tree.watchesPath(vscode.Uri.file(`${ROOT}/new.cs`)), false);
   });

   test("ignores build output inside a watched folder", async () => {
      const { tree } = await load();
      assert.equal(tree.watchesPath(vscode.Uri.file(`${ROOT}/shared/samples/bin/app.dll`)), false);
      assert.equal(tree.watchesPath(vscode.Uri.file(`${ROOT}/shared/samples/more/new.cs`)), true);
   });
});

describe("hover and filter with folders and dependencies", () => {
   test("a lesson hover lists what it depends on and flags what is missing", async () => {
      const { card } = await load();
      const lesson = folderAt(card, "Lessons").lessons[0];
      const hover = await new HoverCards().build({ kind: "lesson", lesson }, FULL_PREVIEW);
      assert.ok(hover);
      assert.ok(hover.value.includes("Depends on a.cs, $(warning) lost.cs (missing)"));
      assert.ok(hover.value.includes("$(folder-opened) Lessons"));
   });

   test("a lesson hover lists the lessons that need it", async () => {
      const { card } = await load();
      const lesson = card.lessons[0];
      const hover = await new HoverCards().build({ kind: "lesson", lesson }, FULL_PREVIEW);
      assert.ok(hover);
      assert.ok(hover.value.includes("Needed by b.cs"));
   });

   test("a folder hover says which kind it is", async () => {
      const { card } = await load();
      const cards = new HoverCards();
      const virtual = await cards.build(folderNode(card, "Lessons"), FULL_PREVIEW);
      const physical = await cards.build(folderNode(card, "Samples"), FULL_PREVIEW);
      assert.ok(virtual && physical);
      assert.ok(virtual.value.includes("Virtual folder"));
      assert.ok(physical.value.includes("Folder on disk"));
   });

   test("the card hover offers the graph link", async () => {
      const { card } = await load();
      const hover = await new HoverCards().build({ kind: "card", card }, FULL_PREVIEW);
      assert.ok(hover);
      assert.ok(hover.value.includes("$(type-hierarchy) Graph"));
   });

   test("the filter matches a folder by name and description", async () => {
      const { card } = await load();
      const byName = buildPredicate("lessons");
      const byDescription = buildPredicate("basics");
      const node = folderNode(card, "Lessons");
      assert.ok(byName.some && byName.value(node));
      assert.ok(byDescription.some && byDescription.value(node));
   });
});
