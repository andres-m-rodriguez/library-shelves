import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import { findCycle, layoutGraph, type GraphLayout, type GraphLesson, type GraphNode } from "../../src/library/lessonGraph";
import { escapeHtml, renderGraphHtml, renderMessageHtml, themeVariable, type GraphView, type LaneInfo } from "../../src/library/lessonGraphHtml";

const NONCE = "abc123";

function lesson(id: string, dependsOn: string[] = [], folder = ""): GraphLesson {
   return { id, label: id, folder, dependsOn };
}

function nodeOf(layout: GraphLayout, id: string): GraphNode {
   const node = layout.nodes.find((candidate) => candidate.id === id);
   assert.ok(node, `expected a node for ${id}`);
   return node;
}

function viewOf(layout: GraphLayout, lanes: [string, LaneInfo][] = []): GraphView {
   return { title: "Lesson graph of MyCard.md", nonce: NONCE, layout, lanes: new Map(lanes), colors: new Map<string, string>() };
}

describe("layoutGraph layering", () => {
   test("a lesson sits one layer after the deepest lesson it depends on", () => {
      const layout = layoutGraph([lesson("a"), lesson("b", ["a"]), lesson("c", ["a", "b"]), lesson("d")]);
      assert.equal(nodeOf(layout, "a").layer, 0);
      assert.equal(nodeOf(layout, "b").layer, 1);
      assert.equal(nodeOf(layout, "c").layer, 2);
      assert.equal(nodeOf(layout, "d").layer, 0);
      assert.equal(layout.layers, 3);
   });

   test("order of the input does not change the layers", () => {
      const layout = layoutGraph([lesson("c", ["b"]), lesson("b", ["a"]), lesson("a")]);
      assert.deepEqual([nodeOf(layout, "a").layer, nodeOf(layout, "b").layer, nodeOf(layout, "c").layer], [0, 1, 2]);
   });

   test("edges run from the dependency to the dependent", () => {
      const layout = layoutGraph([lesson("a"), lesson("b", ["a"])]);
      assert.deepEqual(layout.edges, [{ from: "a", to: "b", cyclic: false }]);
   });

   test("a repeated dependency makes one edge", () => {
      const layout = layoutGraph([lesson("a"), lesson("b", ["a", "a"])]);
      assert.equal(layout.edges.length, 1);
   });

   test("lessons in the same layer of a lane get their own rows", () => {
      const layout = layoutGraph([lesson("a"), lesson("b"), lesson("c", ["a"])]);
      assert.equal(nodeOf(layout, "a").row, 0);
      assert.equal(nodeOf(layout, "b").row, 1);
      assert.equal(nodeOf(layout, "c").row, 0);
      assert.equal(layout.rows, 2);
   });

   test("no lessons gives an empty layout", () => {
      const layout = layoutGraph([]);
      assert.deepEqual(layout, { nodes: [], edges: [], lanes: [], layers: 0, rows: 0 });
   });
});

describe("layoutGraph cycles and missing targets", () => {
   test("a cycle terminates and marks the closing edge", () => {
      const layout = layoutGraph([lesson("a", ["c"]), lesson("b", ["a"]), lesson("c", ["b"])]);
      const cyclic = layout.edges.filter((edge) => edge.cyclic);
      assert.equal(layout.nodes.length, 3);
      assert.equal(layout.edges.length, 3);
      assert.equal(cyclic.length, 1);
      assert.ok(layout.nodes.every((node) => Number.isFinite(node.layer)));
   });

   test("a lesson that depends on itself is a cyclic edge and stays in layer 0", () => {
      const layout = layoutGraph([lesson("a", ["a"])]);
      assert.deepEqual(layout.edges, [{ from: "a", to: "a", cyclic: true }]);
      assert.equal(nodeOf(layout, "a").layer, 0);
   });

   test("a dependency that is not a lesson becomes a missing node in the first layer", () => {
      const layout = layoutGraph([lesson("b", ["gone.cs"])]);
      const gone = nodeOf(layout, "gone.cs");
      assert.equal(gone.missing, true);
      assert.equal(gone.layer, 0);
      assert.equal(nodeOf(layout, "b").layer, 1);
      assert.equal(nodeOf(layout, "b").missing, false);
   });

   test("a missing dependency shared by two lessons is one node", () => {
      const layout = layoutGraph([lesson("a", ["gone.cs"]), lesson("b", ["gone.cs"])]);
      const missing = layout.nodes.filter((node) => node.missing);
      assert.equal(missing.length, 1);
   });
});

describe("layoutGraph lanes", () => {
   test("each folder gets a lane below the previous one, the card itself first", () => {
      const layout = layoutGraph([lesson("x", [], "Lessons"), lesson("a"), lesson("b"), lesson("y", ["x"], "Lessons")]);
      assert.deepEqual(layout.lanes, [
         { folder: "", top: 0, rows: 2 },
         { folder: "Lessons", top: 2, rows: 1 },
      ]);
      assert.equal(nodeOf(layout, "x").row, 2);
      assert.equal(nodeOf(layout, "y").row, 2);
      assert.equal(nodeOf(layout, "y").layer, 1);
   });

   test("a card with lessons only in folders has no lane for the card itself", () => {
      const layout = layoutGraph([lesson("x", [], "Lessons")]);
      assert.deepEqual(layout.lanes, [{ folder: "Lessons", top: 0, rows: 1 }]);
   });
});

describe("findCycle", () => {
   test("returns the trail back to the start", () => {
      const dependencies = new Map([
         ["a", ["b"]],
         ["b", ["c"]],
         ["c", ["a"]],
      ]);
      assert.deepEqual(findCycle(dependencies, "a"), ["a", "b", "c", "a"]);
   });

   test("returns undefined when nothing leads back", () => {
      const dependencies = new Map([
         ["a", ["b"]],
         ["b", ["c"]],
         ["c", []],
      ]);
      assert.equal(findCycle(dependencies, "a"), undefined);
   });

   test("ignores a cycle that does not include the start and still terminates", () => {
      const dependencies = new Map([
         ["a", ["b"]],
         ["b", ["c"]],
         ["c", ["b"]],
      ]);
      assert.equal(findCycle(dependencies, "a"), undefined);
   });
});

describe("renderGraphHtml", () => {
   test("uses a strict content security policy with the nonce and no outside resources", () => {
      const layout = layoutGraph([lesson("a"), lesson("b", ["a"])]);
      const html = renderGraphHtml(viewOf(layout));
      assert.ok(html.includes(`content="default-src 'none'; style-src 'nonce-${NONCE}'; script-src 'nonce-${NONCE}'"`));
      assert.ok(html.includes(`<script nonce="${NONCE}">`));
      assert.ok(!/https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(html));
      assert.ok(!html.includes(" style="));
   });

   test("draws a clickable node per lesson and an arrow per edge", () => {
      const layout = layoutGraph([lesson("a"), lesson("b", ["a"])]);
      const html = renderGraphHtml(viewOf(layout));
      assert.equal(html.split('role="button"').length - 1, 2);
      assert.equal(html.split('class="edge"').length - 1, 1);
      assert.ok(html.includes('data-id="a"'));
   });

   test("escapes labels and ids", () => {
      const tricky: GraphLesson = { id: 'a"<b>.cs', label: "<script>alert(1)</script>", folder: "", dependsOn: [] };
      const layout = layoutGraph([tricky]);
      const html = renderGraphHtml(viewOf(layout));
      assert.ok(!html.includes("<script>alert"));
      assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/scr..."));
      assert.ok(html.includes('data-id="a&quot;&lt;b&gt;.cs"'));
   });

   test("frames virtual and on disk folders differently", () => {
      const layout = layoutGraph([lesson("a", [], "Lessons"), lesson("b", [], "Samples")]);
      const lanes: [string, LaneInfo][] = [
         ["Lessons", { label: "Lessons", kind: "virtual" }],
         ["Samples", { label: "Samples", kind: "physical" }],
      ];
      const html = renderGraphHtml(viewOf(layout, lanes));
      assert.ok(html.includes('class="lane virtual"'));
      assert.ok(html.includes('class="lane physical"'));
      assert.ok(html.includes("Lessons (virtual)"));
      assert.ok(html.includes("Samples (on disk)"));
   });

   test("a missing dependency is drawn but cannot be clicked", () => {
      const layout = layoutGraph([lesson("b", ["gone.cs"])]);
      const html = renderGraphHtml(viewOf(layout));
      assert.ok(html.includes('class="node missing"'));
      assert.ok(!html.includes('data-id="gone.cs"'));
   });

   test("a cyclic edge gets its own class", () => {
      const layout = layoutGraph([lesson("a", ["b"]), lesson("b", ["a"])]);
      const html = renderGraphHtml(viewOf(layout));
      assert.ok(html.includes('class="edge cyclic"'));
   });

   test("lesson colors become classes backed by theme variables", () => {
      const layout = layoutGraph([lesson("a")]);
      const view = viewOf(layout);
      view.colors.set("a", "--vscode-charts-red");
      const html = renderGraphHtml(view);
      assert.ok(html.includes(".color-0 rect { stroke: var(--vscode-charts-red);"));
      assert.ok(html.includes('class="node color-0"'));
   });

   test("shows an empty state when the card has no lessons", () => {
      const html = renderGraphHtml(viewOf(layoutGraph([])));
      assert.ok(html.includes("has no lessons yet"));
      assert.ok(!html.includes("<svg"));
   });

   test("hints at Set Dependencies when there are lessons but no edges", () => {
      const html = renderGraphHtml(viewOf(layoutGraph([lesson("a")])));
      assert.ok(html.includes("No dependencies yet"));
   });

   test("renderMessageHtml escapes the message", () => {
      const html = renderMessageHtml("Lesson graph", NONCE, "gone <b>");
      assert.ok(html.includes("gone &lt;b&gt;"));
   });
});

describe("graph html helpers", () => {
   test("themeVariable maps a theme color id to its CSS variable", () => {
      assert.equal(themeVariable("charts.red"), "--vscode-charts-red");
      assert.equal(themeVariable("descriptionForeground"), "--vscode-descriptionForeground");
   });

   test("themeVariable rejects anything that is not a theme color id", () => {
      assert.equal(themeVariable("red; } body { display: none"), undefined);
   });

   test("escapeHtml covers the five characters", () => {
      assert.equal(escapeHtml(`<a href="x">'&`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
   });
});
