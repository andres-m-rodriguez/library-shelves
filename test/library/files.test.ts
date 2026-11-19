import { strict as assert } from "node:assert";
import { afterEach, describe, test } from "node:test";
import * as vscode from "vscode";
import { exists, isDirectory, listFolders } from "../../src/library/files";
import { resetFiles, seedFile, seedFolder } from "../stubs/vscode";

const ROOT = "C:/library";
const NO_SKIP = new Set<string>();

function pathsOf(uris: vscode.Uri[]): string[] {
   return uris.map((uri) => uri.fsPath);
}

function seedTree(): void {
   seedFolder(`${ROOT}/week1`);
   seedFile(`${ROOT}/week1/intro.md`, "intro");
   seedFile(`${ROOT}/week1/day1/warmup.cs`, "code");
   seedFolder(`${ROOT}/week1/day2`);
   seedFile(`${ROOT}/week2/notes.md`, "notes");
   seedFile(`${ROOT}/node_modules/pkg/index.js`, "js");
   seedFile(`${ROOT}/library.json`, "{}");
}

afterEach(() => {
   resetFiles();
});

describe("listFolders", () => {
   test("returns parents before their children, depth first", async () => {
      seedTree();
      const root = vscode.Uri.file(ROOT);
      const found = await listFolders(root, NO_SKIP);
      const paths = pathsOf(found);
      const expected = [
         `${ROOT}/node_modules`,
         `${ROOT}/node_modules/pkg`,
         `${ROOT}/week1`,
         `${ROOT}/week1/day1`,
         `${ROOT}/week1/day2`,
         `${ROOT}/week2`,
      ];
      assert.deepEqual(paths, expected);
   });

   test("never lists files", async () => {
      seedTree();
      const root = vscode.Uri.file(ROOT);
      const found = await listFolders(root, NO_SKIP);
      const paths = pathsOf(found);
      assert.ok(!paths.includes(`${ROOT}/library.json`));
      assert.ok(!paths.includes(`${ROOT}/week1/intro.md`));
   });

   test("skips names in the skip set and does not descend into them", async () => {
      seedTree();
      const root = vscode.Uri.file(ROOT);
      const skip = new Set(["node_modules", "week2"]);
      const found = await listFolders(root, skip);
      const paths = pathsOf(found);
      assert.deepEqual(paths, [`${ROOT}/week1`, `${ROOT}/week1/day1`, `${ROOT}/week1/day2`]);
   });

   test("matches skipped names by lower case", async () => {
      seedFolder(`${ROOT}/Node_Modules/inner`);
      seedFolder(`${ROOT}/src`);
      const root = vscode.Uri.file(ROOT);
      const skip = new Set(["node_modules"]);
      const found = await listFolders(root, skip);
      assert.deepEqual(pathsOf(found), [`${ROOT}/src`]);
   });

   test("skipping applies at every depth", async () => {
      seedFolder(`${ROOT}/week1/bin/debug`);
      seedFolder(`${ROOT}/week1/src`);
      const root = vscode.Uri.file(ROOT);
      const skip = new Set(["bin"]);
      const found = await listFolders(root, skip);
      assert.deepEqual(pathsOf(found), [`${ROOT}/week1`, `${ROOT}/week1/src`]);
   });

   test("returns an empty list for an unknown root", async () => {
      seedTree();
      const root = vscode.Uri.file("C:/elsewhere");
      const found = await listFolders(root, NO_SKIP);
      assert.deepEqual(found, []);
   });

   test("returns an empty list for a folder without subfolders", async () => {
      seedFolder(`${ROOT}/week1`);
      seedFile(`${ROOT}/week1/intro.md`, "intro");
      const root = vscode.Uri.file(`${ROOT}/week1`);
      const found = await listFolders(root, NO_SKIP);
      assert.deepEqual(found, []);
   });

   test("returned uris are joined from the root", async () => {
      seedFolder(`${ROOT}/week1`);
      const root = vscode.Uri.file(ROOT);
      const found = await listFolders(root, NO_SKIP);
      const expected = vscode.Uri.joinPath(root, "week1");
      assert.equal(found.length, 1);
      assert.equal(found[0].fsPath, expected.fsPath);
      assert.equal(found[0].toString(), expected.toString());
   });
});

describe("isDirectory and exists", () => {
   test("a seeded folder is a directory that exists", async () => {
      seedFolder(`${ROOT}/week1`);
      const uri = vscode.Uri.file(`${ROOT}/week1`);
      assert.equal(await isDirectory(uri), true);
      assert.equal(await exists(uri), true);
   });

   test("a seeded file exists but is not a directory", async () => {
      seedFile(`${ROOT}/intro.md`, "intro");
      const uri = vscode.Uri.file(`${ROOT}/intro.md`);
      assert.equal(await isDirectory(uri), false);
      assert.equal(await exists(uri), true);
   });

   test("an unknown path neither exists nor is a directory", async () => {
      const uri = vscode.Uri.file(`${ROOT}/gone`);
      assert.equal(await isDirectory(uri), false);
      assert.equal(await exists(uri), false);
   });
});
