import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import * as vscode from "vscode";
import type { Card, CardMeta, Node } from "../../src/contracts";
import { LibraryTree } from "../../src/tree/libraryTree";

const JSON_PATH = "C:/library/library.json";
const FILE_CARD_PATH = "C:/library/variables.md";
const FOLDER_CARD_PATH = "C:/library/week1";
const DAY = "2026-10-19";
const MISSING_TOOLTIP = "The library lists this module, but the file or folder does not exist";

interface CardOptions {
   isFolder?: boolean;
   exists?: boolean;
   meta?: CardMeta;
}

interface Command {
   command: string;
   title: string;
   arguments: unknown[];
}

function makeCard(options: CardOptions = {}): Card {
   const isFolder = options.isFolder === true;
   const exists = options.exists !== false;
   const meta = options.meta === undefined ? {} : options.meta;
   const fsPath = isFolder ? FOLDER_CARD_PATH : FILE_CARD_PATH;
   const name = isFolder ? "week1" : "variables.md";
   const uri = vscode.Uri.file(fsPath);
   const jsonUri = vscode.Uri.file(JSON_PATH);
   return { uri, name, exists, isFolder, day: DAY, meta, lessons: [], folders: [], jsonUri, key: name };
}

function cardNode(card: Card): Node {
   return { kind: "card", card };
}

function itemFor(card: Card): vscode.TreeItem {
   const tree = new LibraryTree();
   tree.fileTypes.set(JSON_PATH, {});
   return tree.getTreeItem(cardNode(card));
}

function commandOf(item: vscode.TreeItem): Command {
   return item.command as Command;
}

describe("LibraryTree.getTreeItem folder cards", () => {
   test("a folder card gets the folder theme icon", () => {
      const card = makeCard({ isFolder: true });
      const item = itemFor(card);
      assert.equal(item.iconPath, vscode.ThemeIcon.Folder);
   });

   test("a folder card reveals itself in the explorer when clicked", () => {
      const card = makeCard({ isFolder: true });
      const item = itemFor(card);
      const command = commandOf(item);
      assert.equal(command.command, "revealInExplorer");
      assert.deepEqual(command.arguments, [card.uri]);
   });

   test("a folder card keeps the card context value and its folder name as label", () => {
      const card = makeCard({ isFolder: true });
      const item = itemFor(card);
      assert.equal(item.contextValue, "card");
      assert.equal(item.label, "week1");
   });

   test("a missing folder card shows missing with the folder tooltip", () => {
      const card = makeCard({ isFolder: true, exists: false });
      const item = itemFor(card);
      assert.equal(item.description, "missing");
      assert.equal(item.tooltip, MISSING_TOOLTIP);
   });

   test("a folder card with a codicon icon keeps the chosen icon", () => {
      const card = makeCard({ isFolder: true, meta: { icon: "$(beaker)" } });
      const item = itemFor(card);
      assert.ok(item.iconPath instanceof vscode.ThemeIcon);
      assert.equal(item.iconPath.id, "beaker");
   });
});

describe("LibraryTree.getTreeItem file cards", () => {
   test("a file card gets the file theme icon", () => {
      const card = makeCard();
      const item = itemFor(card);
      assert.equal(item.iconPath, vscode.ThemeIcon.File);
   });

   test("a file card opens itself when clicked", () => {
      const card = makeCard();
      const item = itemFor(card);
      const command = commandOf(item);
      assert.equal(command.command, "vscode.open");
      assert.deepEqual(command.arguments, [card.uri]);
   });

   test("an existing file card has no missing tooltip", () => {
      const card = makeCard();
      const item = itemFor(card);
      assert.equal(item.tooltip, undefined);
      assert.notEqual(item.description, "missing");
   });

   test("a missing file card shows missing with the same tooltip", () => {
      const card = makeCard({ exists: false });
      const item = itemFor(card);
      assert.equal(item.description, "missing");
      assert.equal(item.tooltip, MISSING_TOOLTIP);
   });
});
