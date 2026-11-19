import type { GraphLane, GraphLayout, GraphNode } from "./lessonGraph";

export type LaneKind = "root" | "virtual" | "physical";

export interface LaneInfo {
   label: string;
   kind: LaneKind;
}

export interface GraphView {
   title: string;
   nonce: string;
   layout: GraphLayout;
   lanes: Map<string, LaneInfo>;
   colors: Map<string, string>;
}

interface Box {
   x: number;
   y: number;
}

const NODE_WIDTH = 190;
const NODE_HEIGHT = 34;
const COLUMN_GAP = 72;
const ROW_GAP = 14;
const LANE_TOP = 30;
const LANE_BOTTOM = 14;
const LANE_SIDE = 16;
const LANE_GAP = 14;
const MARGIN = 20;
const LABEL_CHARS = 24;
const THEME_ID = /^[a-zA-Z]+(\.[a-zA-Z]+)*$/;

export function escapeHtml(text: string): string {
   return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
}

export function themeVariable(themeId: string): string | undefined {
   return THEME_ID.test(themeId) ? `--vscode-${themeId.replace(/\./g, "-")}` : undefined;
}

export function renderGraphHtml(view: GraphView): string {
   const body = view.layout.nodes.length ? graphBody(view) : emptyBody(view.title);
   return page(view, body);
}

export function renderMessageHtml(title: string, nonce: string, message: string): string {
   const layout: GraphLayout = { nodes: [], edges: [], lanes: [], layers: 0, rows: 0 };
   const view: GraphView = { title, nonce, layout, lanes: new Map(), colors: new Map() };
   return page(view, `<p class="empty">${escapeHtml(message)}</p>`);
}

function emptyBody(title: string): string {
   const name = escapeHtml(title);
   return `<p class="empty">${name} has no lessons yet. Add lessons to the card, then use Set Dependencies on a lesson to connect them.</p>`;
}

function laneHeight(lane: GraphLane): number {
   return LANE_TOP + lane.rows * (NODE_HEIGHT + ROW_GAP) - ROW_GAP + LANE_BOTTOM;
}

function shorten(label: string): string {
   return label.length > LABEL_CHARS ? `${label.slice(0, LABEL_CHARS - 3)}...` : label;
}

function graphBody(view: GraphView): string {
   const { layout } = view;
   const laneTops = new Map<string, number>();
   let cursor = MARGIN;
   for (const lane of layout.lanes) {
      laneTops.set(lane.folder, cursor);
      cursor += laneHeight(lane) + LANE_GAP;
   }
   const height = cursor - LANE_GAP + MARGIN;
   const laneWidth = LANE_SIDE * 2 + layout.layers * (NODE_WIDTH + COLUMN_GAP) - COLUMN_GAP;
   const width = laneWidth + MARGIN * 2;

   const laneOf = new Map(layout.lanes.map((lane) => [lane.folder, lane]));
   const boxes = new Map<string, Box>();
   for (const node of layout.nodes) {
      const lane = laneOf.get(node.folder);
      const laneTop = laneTops.get(node.folder) ?? MARGIN;
      const localRow = node.row - (lane ? lane.top : 0);
      const x = MARGIN + LANE_SIDE + node.layer * (NODE_WIDTH + COLUMN_GAP);
      const y = laneTop + LANE_TOP + localRow * (NODE_HEIGHT + ROW_GAP);
      boxes.set(node.id, { x, y });
   }

   const colorClasses = new Map<string, string>();
   for (const variable of view.colors.values()) {
      if (!colorClasses.has(variable)) {
         colorClasses.set(variable, `color-${colorClasses.size}`);
      }
   }

   const lanes = layout.lanes.map((lane) => laneMarkup(lane, view.lanes.get(lane.folder), laneTops.get(lane.folder) ?? MARGIN, laneWidth));
   const edges = layout.edges.map((edge) => {
      const from = boxes.get(edge.from);
      const to = boxes.get(edge.to);
      if (!from || !to) {
         return "";
      }
      const startX = from.x + NODE_WIDTH;
      const startY = from.y + NODE_HEIGHT / 2;
      const endX = to.x - 7;
      const endY = to.y + NODE_HEIGHT / 2;
      const bend = Math.max(COLUMN_GAP / 2, Math.abs(endX - startX) / 2);
      const path = `M ${startX} ${startY} C ${startX + bend} ${startY}, ${endX - bend} ${endY}, ${endX} ${endY}`;
      const kind = edge.cyclic ? "edge cyclic" : "edge";
      const marker = edge.cyclic ? "arrow-cyclic" : "arrow";
      return `<path class="${kind}" d="${path}" marker-end="url(#${marker})"/>`;
   });
   const nodes = layout.nodes.map((node) => {
      const box = boxes.get(node.id) as Box;
      const variable = view.colors.get(node.id);
      const colorClass = variable === undefined ? undefined : colorClasses.get(variable);
      return nodeMarkup(node, box, colorClass);
   });
   const colorRules = [...colorClasses.entries()].map(([variable, name]) => `.${name} rect { stroke: var(${variable}); stroke-width: 2; }`);
   const hint = layout.edges.length ? "" : `<p class="hint">No dependencies yet. Right-click a lesson in the Library view and choose Set Dependencies.</p>`;

   return [
      `<style nonce="${view.nonce}">${colorRules.join("\n")}</style>`,
      hint,
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Lesson dependency graph">`,
      `<defs>`,
      `<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="arrowhead" d="M 0 0 L 10 5 L 0 10 z"/></marker>`,
      `<marker id="arrow-cyclic" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="arrowhead cyclic" d="M 0 0 L 10 5 L 0 10 z"/></marker>`,
      `</defs>`,
      ...lanes,
      ...edges,
      ...nodes,
      `</svg>`,
      `<p class="legend">Arrows point from a lesson to the lessons that depend on it. Solid frame: folder on disk. Dashed frame: virtual folder. Dashed box: a dependency that is not in this card. Dashed arrow: part of a cycle.</p>`,
   ].join("\n");
}

function laneMarkup(lane: GraphLane, info: LaneInfo | undefined, top: number, width: number): string {
   const kind: LaneKind = info ? info.kind : "root";
   const label = info ? info.label : lane.folder;
   const suffix = kind === "virtual" ? " (virtual)" : kind === "physical" ? " (on disk)" : "";
   const height = laneHeight(lane);
   return [
      `<g class="lane ${kind}">`,
      `<rect x="${MARGIN}" y="${top}" width="${width}" height="${height}" rx="8"/>`,
      `<text x="${MARGIN + LANE_SIDE}" y="${top + 19}">${escapeHtml(label)}${suffix}</text>`,
      `</g>`,
   ].join("");
}

function nodeMarkup(node: GraphNode, box: Box, colorClass: string | undefined): string {
   const classes = ["node"];
   if (node.missing) {
      classes.push("missing");
   }
   if (colorClass !== undefined) {
      classes.push(colorClass);
   }
   const id = escapeHtml(node.id);
   const action = node.missing ? "" : ` data-id="${id}" tabindex="0" role="button"`;
   const tip = node.missing ? `${id} is not a lesson of this card` : id;
   return [
      `<g class="${classes.join(" ")}"${action}>`,
      `<title>${tip}</title>`,
      `<rect x="${box.x}" y="${box.y}" width="${NODE_WIDTH}" height="${NODE_HEIGHT}" rx="6"/>`,
      `<text x="${box.x + NODE_WIDTH / 2}" y="${box.y + NODE_HEIGHT / 2}">${escapeHtml(shorten(node.label))}</text>`,
      `</g>`,
   ].join("");
}

function page(view: GraphView, body: string): string {
   const { nonce } = view;
   const csp = `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'`;
   return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(view.title)}</title>
<style nonce="${nonce}">
body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); padding: 12px 16px; }
h1 { font-size: 1.2em; font-weight: 600; margin: 0 0 10px; }
.scroll { overflow: auto; }
.empty, .hint, .legend { color: var(--vscode-descriptionForeground); }
.legend { font-size: 0.9em; margin-top: 12px; }
svg text { font-family: var(--vscode-font-family); font-size: 12px; fill: var(--vscode-foreground); }
.lane rect { fill: var(--vscode-sideBar-background); stroke: var(--vscode-panel-border); stroke-width: 1; }
.lane.root rect { fill: none; stroke: none; }
.lane.virtual rect { stroke-dasharray: 6 4; }
.lane text { fill: var(--vscode-descriptionForeground); font-weight: 600; }
.node rect { fill: var(--vscode-editorWidget-background); stroke: var(--vscode-editorWidget-border, var(--vscode-panel-border)); stroke-width: 1; }
.node text { text-anchor: middle; dominant-baseline: central; pointer-events: none; }
.node[data-id] { cursor: pointer; }
.node[data-id]:hover rect, .node[data-id]:focus rect { fill: var(--vscode-list-hoverBackground); stroke: var(--vscode-focusBorder); }
.node:focus { outline: none; }
.node.missing rect { fill: none; stroke: var(--vscode-editorWarning-foreground); stroke-dasharray: 4 3; }
.node.missing text { fill: var(--vscode-editorWarning-foreground); }
.edge { fill: none; stroke: var(--vscode-descriptionForeground); stroke-width: 1.4; }
.edge.cyclic { stroke: var(--vscode-editorWarning-foreground); stroke-dasharray: 5 4; }
.arrowhead { fill: var(--vscode-descriptionForeground); }
.arrowhead.cyclic { fill: var(--vscode-editorWarning-foreground); }
</style>
</head>
<body>
<h1>${escapeHtml(view.title)}</h1>
<div class="scroll">
${body}
</div>
<script nonce="${nonce}">
const api = acquireVsCodeApi();
for (const node of document.querySelectorAll("[data-id]")) {
   const open = () => api.postMessage({ type: "open", id: node.getAttribute("data-id") });
   node.addEventListener("click", open);
   node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
         event.preventDefault();
         open();
      }
   });
}
</script>
</body>
</html>`;
}
