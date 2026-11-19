import { randomBytes } from "node:crypto";
import * as path from "path";
import * as vscode from "vscode";
import type { Card, Lesson, Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { allFolders } from "../../library/cardContents";
import { layoutGraph, type GraphLesson } from "../../library/lessonGraph";
import { renderGraphHtml, renderMessageHtml, themeVariable, type LaneInfo } from "../../library/lessonGraphHtml";
import { none, option, some, type Option } from "../../option";
import { parsers } from "../../parsers";
import { dependenciesOf } from "./setDependencies";

interface OpenGraph {
   panel: vscode.WebviewPanel;
   nonce: string;
   json: string;
   key: string;
   html: string;
}

let current: Option<OpenGraph> = none;

export function showLessonGraph(ctx: FeatureContext, node: Option<Node>): void {
   const card = ctx.selection.cardOf(node);
   if (!card.some) {
      ctx.dialogs.info("Select a card, or something inside one, in the Library view to see its lesson graph.");
      return;
   }
   const open = current.some ? current.value : createPanel(ctx);
   open.json = card.value.jsonUri.fsPath;
   open.key = card.value.key;
   current = some(open);
   open.panel.reveal(vscode.ViewColumn.Beside, true);
   render(ctx);
}

export function watchGraph(ctx: FeatureContext): vscode.Disposable {
   return ctx.tree.onDidChangeTreeData(() => render(ctx));
}

function createPanel(ctx: FeatureContext): OpenGraph {
   const options: vscode.WebviewOptions = { enableScripts: true, localResourceRoots: [] };
   const panel = vscode.window.createWebviewPanel("libraryLessonGraph", "Lesson Graph", vscode.ViewColumn.Beside, options);
   const bytes = randomBytes(16);
   const open: OpenGraph = { panel, nonce: bytes.toString("hex"), json: "", key: "", html: "" };
   panel.onDidDispose(() => {
      current = none;
   });
   panel.webview.onDidReceiveMessage((message: unknown) => openLesson(ctx, message));
   return open;
}

function cardOf(ctx: FeatureContext, open: OpenGraph): Option<Card> {
   const found = ctx.tree.cards.find((card) => card.jsonUri.fsPath === open.json && card.key === open.key);
   return option(found);
}

function render(ctx: FeatureContext): void {
   if (!current.some) {
      return;
   }
   const open = current.value;
   const card = cardOf(ctx, open);
   const title = card.some ? `Lesson graph of ${card.value.name}` : "Lesson graph";
   const html = card.some
      ? graphHtml(ctx, card.value, title, open.nonce)
      : renderMessageHtml(title, open.nonce, "This card is no longer in the library. Open the graph from another card.");
   open.panel.title = card.some ? `Graph: ${card.value.name}` : "Lesson Graph";
   if (html !== open.html) {
      open.html = html;
      open.panel.webview.html = html;
   }
}

function graphHtml(ctx: FeatureContext, card: Card, title: string, nonce: string): string {
   const lanes = new Map<string, LaneInfo>([["", { label: card.name, kind: "root" }]]);
   const folders = allFolders(card);
   for (const folder of folders) {
      lanes.set(folder.path, { label: folder.path, kind: folder.physical ? "physical" : "virtual" });
   }
   const laneOrder = ["", ...folders.map((folder) => folder.path)];
   const byLane = [...card.lessons].sort((a, b) => laneOrder.indexOf(a.folderPath) - laneOrder.indexOf(b.folderPath));
   const lessons: GraphLesson[] = byLane.map((lesson) => ({
      id: lesson.meta.name,
      label: labelOf(ctx, lesson),
      folder: lesson.folderPath,
      dependsOn: dependenciesOf(lesson),
   }));
   const colors = new Map<string, string>();
   for (const lesson of card.lessons) {
      const color = option(lesson.meta.color);
      const variable = color.some ? option(themeVariable(parsers.color.themeId(color.value))) : none;
      if (variable.some) {
         colors.set(lesson.meta.name, variable.value);
      }
   }
   const layout = layoutGraph(lessons);
   return renderGraphHtml({ title, nonce, layout, lanes, colors });
}

function labelOf(ctx: FeatureContext, lesson: Lesson): string {
   const row = ctx.tree.rowFor({ kind: "lesson", lesson });
   const title = option(lesson.meta.title);
   return row.label === "title" && title.some && title.value ? title.value : path.basename(lesson.meta.name);
}

async function openLesson(ctx: FeatureContext, message: unknown): Promise<void> {
   const received = option(message);
   if (!current.some || !received.some || typeof received.value !== "object") {
      return;
   }
   const { type, id } = received.value as Record<string, unknown>;
   const card = cardOf(ctx, current.value);
   if (type !== "open" || typeof id !== "string" || !card.some) {
      return;
   }
   const lesson = option(card.value.lessons.find((candidate) => candidate.meta.name === id));
   if (lesson.some) {
      await vscode.commands.executeCommand("vscode.open", lesson.value.uri);
   }
}
