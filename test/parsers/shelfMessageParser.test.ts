import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import { ShelfMessageParser } from "../../src/parsers/shelfMessageParser";

const parser = new ShelfMessageParser();

describe("ShelfMessageParser", () => {
   test("accepts the messages that carry no data", () => {
      for (const type of ["ready", "newCard", "newCategory", "openText", "background"]) {
         assert.deepEqual(parser.parse({ type, extra: 1 }), { type });
      }
   });

   test("accepts an action on a card, a lesson and a category", () => {
      assert.deepEqual(parser.parse({ type: "action", action: "open", ref: { kind: "card", key: "If.md" } }), {
         type: "action",
         action: "open",
         ref: { kind: "card", key: "If.md" },
      });
      assert.deepEqual(parser.parse({ type: "action", action: "run", ref: { kind: "lesson", cardKey: "If.md", name: "a.cs" } }), {
         type: "action",
         action: "run",
         ref: { kind: "lesson", cardKey: "If.md", name: "a.cs" },
      });
      assert.deepEqual(parser.parse({ type: "action", action: "renameCategory", ref: { kind: "category", name: "Basics" } }), {
         type: "action",
         action: "renameCategory",
         ref: { kind: "category", name: "Basics" },
      });
   });

   test("drops fields the reference does not need", () => {
      const parsed = parser.parse({ type: "action", action: "open", ref: { kind: "card", key: "If.md", json: "C:/x" } });
      assert.deepEqual(parsed, { type: "action", action: "open", ref: { kind: "card", key: "If.md" } });
   });

   test("rejects unknown actions, so a page cannot name an arbitrary command", () => {
      assert.equal(parser.parse({ type: "action", action: "workbench.action.quit", ref: { kind: "card", key: "If.md" } }), undefined);
      assert.equal(parser.parse({ type: "action", action: 3, ref: { kind: "card", key: "If.md" } }), undefined);
   });

   test("accepts a known card style and rejects others", () => {
      assert.deepEqual(parser.parse({ type: "cardStyle", style: "reveal" }), { type: "cardStyle", style: "reveal" });
      assert.equal(parser.parse({ type: "cardStyle", style: "neon" }), undefined);
      assert.equal(parser.parse({ type: "cardStyle" }), undefined);
      assert.equal(parser.cardStyle("cover"), "cover");
      assert.equal(parser.cardStyle(3), undefined);
   });

   test("rejects malformed references", () => {
      assert.equal(parser.parse({ type: "action", action: "open" }), undefined);
      assert.equal(parser.parse({ type: "action", action: "open", ref: { kind: "card" } }), undefined);
      assert.equal(parser.parse({ type: "action", action: "open", ref: { kind: "lesson", cardKey: "If.md" } }), undefined);
      assert.equal(parser.parse({ type: "action", action: "open", ref: { kind: "day", key: "x" } }), undefined);
   });

   test("rejects anything that is not a known message", () => {
      for (const value of [undefined, null, "ready", 7, [], {}, { type: "delete" }]) {
         assert.equal(parser.parse(value), undefined);
      }
   });
});

describe("ShelfMessageParser lesson links", () => {
   test("reads a link between two lessons of a card", () => {
      const parser = new ShelfMessageParser();
      const message = { type: "lessonLink", card: "If.md", prerequisite: "a.cs", lesson: "b.cs" };
      assert.deepEqual(parser.parse(message), message);
      assert.deepEqual(parser.parse({ ...message, type: "lessonUnlink" }), { ...message, type: "lessonUnlink" });
   });

   test("drops a lesson link that names no lesson", () => {
      const parser = new ShelfMessageParser();
      assert.equal(parser.parse({ type: "lessonLink", card: "If.md", prerequisite: "a.cs" }), undefined);
   });
});

describe("ShelfMessageParser details", () => {
   test("reads the fields of a module patch and drops the ones it does not know", () => {
      const parsed = parser.parse({
         type: "cardDetails",
         card: "If.md",
         patch: { title: "  If   and else ", description: "Two\nlines\u0007", category: "Basics", color: "blue", icon: "book", order: 9 },
      });
      assert.deepEqual(parsed, {
         type: "cardDetails",
         card: "If.md",
         patch: { title: "If and else", description: "Two lines", category: "Basics", color: "blue", icon: "book" },
      });
   });

   test("an empty value clears a field", () => {
      const parsed = parser.parse({ type: "cardDetails", card: "If.md", patch: { title: " ", category: "", color: "", icon: "" } });
      assert.deepEqual(parsed, { type: "cardDetails", card: "If.md", patch: { title: "", category: "", color: "", icon: "" } });
   });

   test("rejects a module patch with a value it cannot trust", () => {
      const long = "x".repeat(121);
      assert.equal(parser.parse({ type: "cardDetails", card: "If.md", patch: { title: 3 } }), undefined);
      assert.equal(parser.parse({ type: "cardDetails", card: "If.md", patch: { title: long } }), undefined);
      assert.equal(parser.parse({ type: "cardDetails", card: "If.md", patch: { color: "charts.red" } }), undefined);
      assert.equal(parser.parse({ type: "cardDetails", card: "If.md", patch: { icon: "$(book)" } }), undefined);
      assert.equal(parser.parse({ type: "cardDetails", card: "If.md", patch: { title: "Fine", icon: "rocket" } }), undefined);
   });

   test("rejects a patch that changes nothing or names no module", () => {
      assert.equal(parser.parse({ type: "cardDetails", card: "If.md", patch: {} }), undefined);
      assert.equal(parser.parse({ type: "cardDetails", card: "If.md", patch: { order: 1 } }), undefined);
      assert.equal(parser.parse({ type: "cardDetails", card: "If.md" }), undefined);
      assert.equal(parser.parse({ type: "cardDetails", card: "", patch: { title: "x" } }), undefined);
      assert.equal(parser.parse({ type: "cardDetails", patch: { title: "x" } }), undefined);
   });

   test("reads an item patch, which has no category and no icon", () => {
      const parsed = parser.parse({
         type: "lessonDetails",
         card: "If.md",
         lesson: "week1/a.cs",
         patch: { title: "First", description: "", color: "green", category: "Basics", icon: "book" },
      });
      assert.deepEqual(parsed, {
         type: "lessonDetails",
         card: "If.md",
         lesson: "week1/a.cs",
         patch: { title: "First", description: "", color: "green" },
      });
   });

   test("reads a module to create, with the name left as typed for the extension to judge", () => {
      const parsed = parser.parse({ type: "createCard", category: "Basics", name: " ../up ", kind: "folder", path: "C:/x" });
      assert.deepEqual(parsed, { type: "createCard", category: "Basics", name: " ../up ", kind: "folder" });
      assert.deepEqual(parser.parse({ type: "createCard", category: "", name: "a", kind: "file" }), { type: "createCard", category: "", name: "a", kind: "file" });
   });

   test("rejects a module to create without a known kind or with anything but text", () => {
      assert.equal(parser.parse({ type: "createCard", category: "Basics", name: "a", kind: "existing" }), undefined);
      assert.equal(parser.parse({ type: "createCard", category: "Basics", name: "a" }), undefined);
      assert.equal(parser.parse({ type: "createCard", category: "Basics", name: ["a"], kind: "file" }), undefined);
      assert.equal(parser.parse({ type: "createCard", name: "a", kind: "file" }), undefined);
      assert.equal(parser.parse({ type: "createCard", category: "Basics", name: "x".repeat(2000), kind: "file" }), undefined);
   });

   test("reads the hand off to existing files and a move", () => {
      assert.deepEqual(parser.parse({ type: "addExisting", category: "Flow", extra: 1 }), { type: "addExisting", category: "Flow" });
      assert.equal(parser.parse({ type: "addExisting" }), undefined);
      assert.deepEqual(parser.parse({ type: "moveCard", card: "If.md", category: "", before: "", order: 3 }), { type: "moveCard", card: "If.md", category: "", before: "" });
      assert.deepEqual(parser.parse({ type: "moveCard", card: "If.md", category: "Flow", before: "Loops.md" }), {
         type: "moveCard",
         card: "If.md",
         category: "Flow",
         before: "Loops.md",
      });
   });

   test("rejects a move that names no module or leaves a part out", () => {
      assert.equal(parser.parse({ type: "moveCard", card: "", category: "Flow", before: "" }), undefined);
      assert.equal(parser.parse({ type: "moveCard", card: "If.md", category: "Flow" }), undefined);
      assert.equal(parser.parse({ type: "moveCard", card: "If.md", before: "" }), undefined);
      assert.equal(parser.parse({ type: "moveCard", card: "If.md", category: 3, before: "" }), undefined);
   });

   test("rejects an item patch without an item or with a bad value", () => {
      assert.equal(parser.parse({ type: "lessonDetails", card: "If.md", patch: { title: "x" } }), undefined);
      assert.equal(parser.parse({ type: "lessonDetails", card: "If.md", lesson: "a.cs", patch: { color: "neon" } }), undefined);
      assert.equal(parser.parse({ type: "lessonDetails", card: "If.md", lesson: "a.cs", patch: { icon: "book" } }), undefined);
   });
});
