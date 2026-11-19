import { strict as assert } from "node:assert";
import { afterEach, describe, test } from "node:test";
import * as vscode from "vscode";
import type { Card, CardMeta, LessonFolder } from "../../src/contracts";
import { allFolders, buildCardContents, lessonCount, normalizeFolderPath, rootLessons, scannedDirectories, type Claims } from "../../src/library/cardContents";
import { resetFiles, seedFile, seedFolder } from "../stubs/vscode";

const ROOT = "C:/library";
const JSON_PATH = `${ROOT}/library.json`;

function noClaims(): Claims {
   return { cards: new Set<string>(), listed: new Set<string>() };
}

function makeCard(key: string, meta: CardMeta, isFolder: boolean): Card {
   const uri = vscode.Uri.file(`${ROOT}/${key}`);
   const jsonUri = vscode.Uri.file(JSON_PATH);
   return { uri, name: key, exists: true, isFolder, day: "2026-10-19", meta, lessons: [], folders: [], jsonUri, key };
}

function namesOf(card: Card): string[] {
   return card.lessons.map((lesson) => lesson.meta.name);
}

function folderAt(card: Card, folderPath: string): LessonFolder {
   const folder = allFolders(card).find((candidate) => candidate.path === folderPath);
   assert.ok(folder, `expected a folder at ${folderPath}`);
   return folder;
}

function seedWeek(): void {
   seedFile(JSON_PATH, "{}");
   seedFile(`${ROOT}/week1/intro.md`, "intro");
   seedFile(`${ROOT}/week1/basics.cs`, "code");
   seedFile(`${ROOT}/week1/day1/warmup.cs`, "code");
   seedFile(`${ROOT}/week1/day1/deep/dive.cs`, "code");
   seedFile(`${ROOT}/week1/bin/app.dll`, "binary");
   seedFile(`${ROOT}/week1/node_modules/pkg/index.js`, "js");
   seedFile(`${ROOT}/week1/.cache/state.md`, "state");
}

afterEach(() => {
   resetFiles();
});

describe("buildCardContents on a folder card", () => {
   test("files directly inside become unlisted lessons named relative to library.json", async () => {
      seedWeek();
      const card = makeCard("week1", {}, true);
      await buildCardContents(card, noClaims());
      const root = rootLessons(card);
      const names = root.map((lesson) => lesson.meta.name);
      assert.deepEqual(names, ["week1/basics.cs", "week1/intro.md"]);
      assert.ok(root.every((lesson) => !lesson.listed && lesson.discovered && lesson.exists));
   });

   test("subdirectories become nested folders on disk with their own lessons", async () => {
      seedWeek();
      const card = makeCard("week1", {}, true);
      await buildCardContents(card, noClaims());
      const day1 = folderAt(card, "day1");
      const deep = folderAt(card, "day1/deep");
      assert.equal(day1.physical, true);
      assert.equal(day1.declared, false);
      assert.deepEqual(day1.lessons.map((lesson) => lesson.meta.name), ["week1/day1/warmup.cs"]);
      assert.deepEqual(day1.folders, [deep]);
      assert.deepEqual(deep.lessons.map((lesson) => lesson.meta.name), ["week1/day1/deep/dive.cs"]);
      assert.equal(lessonCount(day1), 2);
   });

   test("build output, dependency and dot folders are skipped", async () => {
      seedWeek();
      const card = makeCard("week1", {}, true);
      await buildCardContents(card, noClaims());
      const paths = allFolders(card).map((folder) => folder.path);
      assert.deepEqual(paths, ["day1", "day1/deep"]);
      assert.equal(card.lessons.length, 4);
   });

   test("a listed entry stands for its file and keeps its details and order", async () => {
      seedWeek();
      const meta: CardMeta = { lessons: [{ name: "week1/intro.md", title: "Start here", order: 1 }] };
      const card = makeCard("week1", meta, true);
      await buildCardContents(card, noClaims());
      const root = rootLessons(card);
      assert.deepEqual(root.map((lesson) => lesson.meta.name), ["week1/intro.md", "week1/basics.cs"]);
      assert.equal(root[0].listed, true);
      assert.equal(root[0].discovered, true);
      assert.equal(root[0].meta.title, "Start here");
   });

   test("a hidden entry keeps the file out", async () => {
      seedWeek();
      const meta: CardMeta = { lessons: [{ name: "week1/intro.md", hidden: true }] };
      const card = makeCard("week1", meta, true);
      await buildCardContents(card, noClaims());
      assert.ok(!namesOf(card).includes("week1/intro.md"));
      assert.ok(namesOf(card).includes("week1/basics.cs"));
   });

   test("library.json, other cards and lessons listed elsewhere are left out", async () => {
      seedWeek();
      seedFile(`${ROOT}/week1/library.json`, "{}");
      const claims = noClaims();
      claims.cards.add("c:/library/week1/intro.md");
      claims.listed.add("c:/library/week1/day1/warmup.cs");
      const card = makeCard("week1", {}, true);
      await buildCardContents(card, claims);
      assert.deepEqual(namesOf(card), ["week1/basics.cs", "week1/day1/deep/dive.cs"]);
   });

   test("a listed lesson inside a subdirectory lands in that folder, unless it names another", async () => {
      seedWeek();
      const meta: CardMeta = {
         lessons: [
            { name: "week1/day1/warmup.cs", title: "Warm up" },
            { name: "week1/day1/deep/dive.cs", folder: "Picked" },
         ],
      };
      const card = makeCard("week1", meta, true);
      await buildCardContents(card, noClaims());
      const day1 = folderAt(card, "day1");
      const picked = folderAt(card, "Picked");
      assert.deepEqual(day1.lessons.map((lesson) => lesson.meta.title), ["Warm up"]);
      assert.equal(picked.physical, false);
      assert.deepEqual(picked.lessons.map((lesson) => lesson.meta.name), ["week1/day1/deep/dive.cs"]);
      assert.deepEqual(folderAt(card, "day1/deep").lessons, []);
   });

   test("a declared entry for a discovered directory keeps it on disk and adds its details", async () => {
      seedWeek();
      const meta: CardMeta = { folders: [{ name: "day1", color: "blue" }] };
      const card = makeCard("week1", meta, true);
      await buildCardContents(card, noClaims());
      const day1 = folderAt(card, "day1");
      assert.equal(day1.physical, true);
      assert.equal(day1.declared, true);
      assert.equal(day1.meta.color, "blue");
      assert.equal(day1.lessons.length, 1);
   });

   test("a directory declared under another name is not shown twice", async () => {
      seedWeek();
      const meta: CardMeta = { folders: [{ name: "First day", path: "week1/day1" }] };
      const card = makeCard("week1", meta, true);
      await buildCardContents(card, noClaims());
      const paths = allFolders(card).map((folder) => folder.path);
      assert.deepEqual(paths, ["First day", "First day/deep"]);
      assert.equal(card.lessons.length, 4);
   });

   test("scannedDirectories lists the card folder and every folder on disk", async () => {
      seedWeek();
      const card = makeCard("week1", {}, true);
      await buildCardContents(card, noClaims());
      const expected = ["c:/library/week1", "c:/library/week1/day1", "c:/library/week1/day1/deep"];
      assert.deepEqual(scannedDirectories(card), expected);
   });
});

describe("buildCardContents on a file card", () => {
   function seedFileCard(): void {
      seedFile(JSON_PATH, "{}");
      seedFile(`${ROOT}/MyCard.md`, "card");
      seedFile(`${ROOT}/declare.cs`, "code");
      seedFile(`${ROOT}/loops.cs`, "code");
      seedFile(`${ROOT}/shared/samples/one.cs`, "code");
      seedFile(`${ROOT}/shared/samples/more/two.cs`, "code");
   }

   test("no folders and only listed lessons when nothing is declared", async () => {
      seedFileCard();
      const card = makeCard("MyCard.md", { lessons: [{ name: "declare.cs" }] }, false);
      await buildCardContents(card, noClaims());
      assert.deepEqual(card.folders, []);
      assert.deepEqual(namesOf(card), ["declare.cs"]);
      assert.equal(card.lessons[0].discovered, false);
   });

   test("a lesson folder value implies a virtual folder, nested by its slashes", async () => {
      seedFileCard();
      const card = makeCard("MyCard.md", { lessons: [{ name: "declare.cs", folder: "Lessons/Basics" }, { name: "loops.cs" }] }, false);
      await buildCardContents(card, noClaims());
      const lessons = folderAt(card, "Lessons");
      const basics = folderAt(card, "Lessons/Basics");
      assert.equal(lessons.physical, false);
      assert.equal(lessons.declared, false);
      assert.deepEqual(lessons.folders, [basics]);
      assert.deepEqual(basics.lessons.map((lesson) => lesson.meta.name), ["declare.cs"]);
      assert.deepEqual(rootLessons(card).map((lesson) => lesson.meta.name), ["loops.cs"]);
   });

   test("a declared virtual folder exists even when empty and sorts by order", async () => {
      seedFileCard();
      const meta: CardMeta = { folders: [{ name: "Later", order: 2 }, { name: "Alpha" }, { name: "First", order: 1 }] };
      const card = makeCard("MyCard.md", meta, false);
      await buildCardContents(card, noClaims());
      assert.deepEqual(card.folders.map((folder) => folder.name), ["First", "Later", "Alpha"]);
      assert.ok(card.folders.every((folder) => folder.declared && !folder.physical && folder.lessons.length === 0));
   });

   test("a folder with a path is a directory whose files are lessons, with nested directories", async () => {
      seedFileCard();
      const card = makeCard("MyCard.md", { folders: [{ name: "Samples", path: "shared/samples" }] }, false);
      await buildCardContents(card, noClaims());
      const samples = folderAt(card, "Samples");
      const more = folderAt(card, "Samples/more");
      assert.equal(samples.physical, true);
      assert.equal(samples.exists, true);
      assert.deepEqual(samples.lessons.map((lesson) => lesson.meta.name), ["shared/samples/one.cs"]);
      assert.deepEqual(more.lessons.map((lesson) => lesson.meta.name), ["shared/samples/more/two.cs"]);
      assert.ok(samples.lessons.every((lesson) => !lesson.listed));
   });

   test("a folder whose directory is gone is kept and marked missing", async () => {
      seedFileCard();
      const card = makeCard("MyCard.md", { folders: [{ name: "Gone", path: "nowhere" }] }, false);
      await buildCardContents(card, noClaims());
      const gone = folderAt(card, "Gone");
      assert.equal(gone.physical, true);
      assert.equal(gone.exists, false);
      assert.deepEqual(gone.lessons, []);
   });

   test("a listed lesson that does not exist is kept as missing", async () => {
      seedFileCard();
      const card = makeCard("MyCard.md", { lessons: [{ name: "gone.cs" }] }, false);
      await buildCardContents(card, noClaims());
      assert.equal(card.lessons[0].exists, false);
      assert.equal(card.lessons[0].listed, true);
   });

   test("an empty directory seeded as a folder card has no lessons", async () => {
      seedFolder(`${ROOT}/empty`);
      const card = makeCard("empty", {}, true);
      await buildCardContents(card, noClaims());
      assert.deepEqual(card.lessons, []);
      assert.deepEqual(card.folders, []);
   });
});

describe("normalizeFolderPath", () => {
   test("trims segments and drops empty ones", () => {
      assert.equal(normalizeFolderPath(" Lessons / Basics/ "), "Lessons/Basics");
      assert.equal(normalizeFolderPath("\\Lessons\\Basics"), "Lessons/Basics");
      assert.equal(normalizeFolderPath("  "), "");
   });
});
