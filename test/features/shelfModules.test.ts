import { strict as assert } from "node:assert";
import * as path from "node:path";
import { afterEach, describe, test } from "node:test";
import * as vscode from "vscode";
import type { CardMeta, Category } from "../../src/contracts";
import type { FeatureContext } from "../../src/extension";
import { moveCard, placeCard, shelfOrder } from "../../src/features/shelf/detailsEdits";
import { checkModuleName, createModule, isListed, listModule } from "../../src/features/shelf/newModule";
import { JsonDocument } from "../../src/library/jsonDocument";
import { none, some } from "../../src/option";
import { Library } from "../../src/services/library";
import { fileText, resetFiles, seedFile, seedFolder } from "../stubs/vscode";

const JSON_PATH = "C:/library/library.shelf";
const JSON_URI = vscode.Uri.file(JSON_PATH);

type Entries = Record<string, CardMeta | Record<string, unknown>>;

async function openWith(entries: Entries): Promise<JsonDocument> {
   const text = JSON.stringify(entries, undefined, 2);
   seedFile(JSON_PATH, text);
   return JsonDocument.open(JSON_URI);
}

function saved(): Entries {
   const text = fileText(JSON_PATH);
   return JSON.parse(text === undefined ? "{}" : text) as Entries;
}

function beside(name: string): string {
   return path.resolve("C:/library", name);
}

function contextWith(categoryNames: string[]): { ctx: FeatureContext; said: string[] } {
   const said: string[] = [];
   const dialogs = {
      info: (message: string) => {
         said.push(message);
      },
      warn: async (message: string) => {
         said.push(message);
      },
   };
   const categories: Category[] = categoryNames.map((name) => ({ name, cards: [], meta: {}, jsonUri: JSON_URI }));
   const tree = { categories, uncategorized: [], cards: [] };
   const library = new Library(dialogs as never);
   const ctx = { dialogs, tree, library } as unknown as FeatureContext;
   return { ctx, said };
}

afterEach(() => {
   resetFiles();
});

describe("checkModuleName", () => {
   test("a file without an extension becomes markdown, a folder keeps its name", () => {
      assert.deepEqual(checkModuleName("  recursion ", "file"), { ok: true, name: "recursion.md" });
      assert.deepEqual(checkModuleName("notes.txt", "file"), { ok: true, name: "notes.txt" });
      assert.deepEqual(checkModuleName("week-3", "folder"), { ok: true, name: "week-3" });
      assert.deepEqual(checkModuleName("v1.2", "folder"), { ok: true, name: "v1.2" });
   });

   test("refuses anything that is not a plain name next to the library", () => {
      const refused = ["", "   ", "a/b", "a\\b", "..", ".", "../up", "..\\up", "C:evil", "/abs", "a\nb", "a\u0000b", "end.", "$graph", "$contents:Basics", "nul", "CON.md", "com1", "a*b", "what?", "__proto__", "x.shelf", "Library.JSON", "library.shelf"];
      for (const name of refused) {
         for (const kind of ["file", "folder"] as const) {
            const checked = checkModuleName(name, kind);
            assert.equal(checked.ok, false, `${JSON.stringify(name)} as ${kind}`);
         }
      }
   });

   test("says why", () => {
      const dots = checkModuleName("..", "file");
      assert.deepEqual(dots, { ok: false, reason: "The name cannot be only dots." });
      const long = checkModuleName("x".repeat(118), "file");
      assert.equal(long.ok, false);
      const fits = checkModuleName("x".repeat(117), "file");
      assert.equal(fits.ok, true);
   });
});

describe("listModule", () => {
   test("lists the module at the end of its category", async () => {
      const doc = await openWith({ "If.md": { category: "Basics", order: 4 }, "Loose.md": { order: 9 } });
      assert.equal(listModule(doc, "recursion.md", some("Basics")), true);
      assert.deepEqual(doc.data()["recursion.md"], { category: "Basics", order: 5 });
   });

   test("without a category it goes after the other loose modules", async () => {
      const doc = await openWith({ "If.md": { category: "Basics", order: 4 }, "Loose.md": { order: 2 } });
      listModule(doc, "notes.txt", none);
      assert.deepEqual(doc.data()["notes.txt"], { order: 3 });
   });

   test("never replaces an entry that is already there, whatever its case", async () => {
      const doc = await openWith({ "If.md": { title: "Kept" }, $graph: { direction: "down" } });
      const before = doc.textOf();
      assert.equal(isListed(doc, "if.MD"), true);
      assert.equal(listModule(doc, "if.md", none), false);
      assert.equal(listModule(doc, "$graph", none), false);
      assert.equal(doc.textOf(), before);
   });
});

describe("createModule", () => {
   test("creates a markdown file and lists it in the category", async () => {
      seedFile(JSON_PATH, JSON.stringify({ "If.md": { category: "Basics", order: 1 } }));
      const { ctx } = contextWith(["Basics"]);
      const reply = await createModule(ctx, JSON_URI, "basics", "recursion", "file");
      assert.deepEqual(reply, { type: "created", category: "basics", key: "recursion.md" });
      assert.equal(fileText(beside("recursion.md")), "# recursion\n");
      assert.deepEqual(saved()["recursion.md"], { category: "Basics", order: 2 });
   });

   test("creates a folder without a category", async () => {
      seedFile(JSON_PATH, "{}");
      const { ctx } = contextWith([]);
      const reply = await createModule(ctx, JSON_URI, "", "week-3", "folder");
      assert.deepEqual(reply, { type: "created", category: "", key: "week-3" });
      const stat = await vscode.workspace.fs.stat(vscode.Uri.file(beside("week-3")));
      assert.equal(stat.type, vscode.FileType.Directory);
      assert.deepEqual(saved()["week-3"], { order: 1 });
   });

   test("refuses a bad name, an unknown category and a name that is taken, and writes nothing", async () => {
      const text = JSON.stringify({ "If.md": {} });
      seedFile(JSON_PATH, text);
      seedFile(beside("there.md"), "old");
      seedFolder(beside("week-1"));
      const { ctx } = contextWith(["Basics"]);
      const attempts: [string, string, "file" | "folder"][] = [
         ["", "../up", "file"],
         ["", "..", "folder"],
         ["Gone", "fine", "file"],
         ["", "if", "file"],
         ["", "there", "file"],
         ["", "week-1", "folder"],
      ];
      for (const [category, name, kind] of attempts) {
         const reply = await createModule(ctx, JSON_URI, category, name, kind);
         assert.equal(reply.type, "createFailed", `${name} as ${kind}`);
      }
      assert.equal(fileText(JSON_PATH), text);
      assert.equal(fileText(beside("there.md")), "old");
      assert.equal(fileText(beside("if.md")), undefined);
      assert.equal(fileText(path.resolve("C:/up.md")), undefined);
   });

   test("the reason for a taken name points at Existing", async () => {
      seedFile(JSON_PATH, "{}");
      seedFile(beside("there.md"), "old");
      const { ctx } = contextWith([]);
      const reply = await createModule(ctx, JSON_URI, "", "there", "file");
      assert.deepEqual(reply, { type: "createFailed", category: "", reason: "there.md already exists. Choose Existing to list it instead." });
   });
});

describe("placeCard", () => {
   const shelf: Entries = {
      "A.md": { category: "Basics", order: 1 },
      "B.md": { category: "Basics", order: 2 },
      "C.md": { category: "Basics", order: 3 },
      "X.md": { category: "Flow", order: 1 },
      "Loose.md": {},
      "$contents:Basics": { category: "Basics", lessons: [] },
      $categories: { Basics: {}, Flow: {} },
   };

   test("reads a shelf in the order the tree shows it", async () => {
      const doc = await openWith({ "b.md": { category: "Basics" }, "a.md": { category: " basics " }, "Z.md": { category: "Basics", order: 1 }, "$contents:Basics": { category: "Basics" } });
      assert.deepEqual(shelfOrder(doc, some("Basics")), ["Z.md", "a.md", "b.md"]);
      assert.deepEqual(shelfOrder(doc, none), []);
   });

   test("moves a module before another one on the same shelf", async () => {
      const doc = await openWith(shelf);
      assert.equal(placeCard(doc, "C.md", some("Basics"), some("A.md")), true);
      assert.deepEqual(shelfOrder(doc, some("Basics")), ["C.md", "A.md", "B.md"]);
      assert.deepEqual(doc.data()["C.md"], { category: "Basics", order: 1 });
      assert.deepEqual(doc.data()["$contents:Basics"], { category: "Basics", lessons: [] });
   });

   test("no target puts it at the end", async () => {
      const doc = await openWith(shelf);
      placeCard(doc, "A.md", some("Basics"), none);
      assert.deepEqual(shelfOrder(doc, some("Basics")), ["B.md", "C.md", "A.md"]);
      placeCard(doc, "B.md", some("Basics"), some("Gone.md"));
      assert.deepEqual(shelfOrder(doc, some("Basics")), ["C.md", "A.md", "B.md"]);
   });

   test("moves a module to another shelf at the place it was dropped", async () => {
      const doc = await openWith(shelf);
      placeCard(doc, "X.md", some("Basics"), some("B.md"));
      assert.deepEqual(shelfOrder(doc, some("Basics")), ["A.md", "X.md", "B.md", "C.md"]);
      assert.deepEqual(shelfOrder(doc, some("Flow")), []);
      placeCard(doc, "X.md", none, some("Loose.md"));
      assert.deepEqual(doc.data()["X.md"], { order: 1 });
      assert.deepEqual(doc.data()["Loose.md"], { order: 2 });
   });

   test("changes nothing when the module is already there", async () => {
      const doc = await openWith(shelf);
      const before = doc.textOf();
      assert.equal(placeCard(doc, "B.md", some("basics"), some("C.md")), true);
      assert.equal(doc.textOf(), before);
   });

   test("refuses what is not a module", async () => {
      const doc = await openWith(shelf);
      const before = doc.textOf();
      assert.equal(placeCard(doc, "Gone.md", some("Basics"), none), false);
      assert.equal(placeCard(doc, "$contents:Basics", some("Flow"), none), false);
      assert.equal(placeCard(doc, "$categories", none, none), false);
      assert.equal(placeCard(doc, "__proto__", none, none), false);
      assert.equal(doc.textOf(), before);
   });
});

describe("moveCard", () => {
   test("writes the move and refuses a category that is not on the shelf", async () => {
      seedFile(JSON_PATH, JSON.stringify({ "A.md": { category: "Basics", order: 1 }, "X.md": { category: "Flow", order: 1 } }));
      const { ctx, said } = contextWith(["Basics", "Flow"]);
      await moveCard(ctx, JSON_URI, "X.md", "Basics", "A.md");
      assert.deepEqual(saved(), { "A.md": { category: "Basics", order: 2 }, "X.md": { category: "Basics", order: 1 } });
      const before = fileText(JSON_PATH);
      await moveCard(ctx, JSON_URI, "X.md", "Nowhere", "");
      await moveCard(ctx, JSON_URI, "Gone.md", "Flow", "");
      assert.equal(fileText(JSON_PATH), before);
      assert.deepEqual(said, ["That category is no longer in the library.", "That module is no longer in the library."]);
   });
});
