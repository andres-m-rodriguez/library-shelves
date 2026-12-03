import * as path from "path";
import type * as vscode from "vscode";
import type { CardMeta, CardPatch, Lesson, LessonPatch } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { isContentsKey } from "../../library/cardContents";
import { isCardMeta, type JsonDocument } from "../../library/jsonDocument";
import { resolveShelfRef } from "../../library/shelf";
import { map, nonEmpty, none, option, orElse, some, type Option } from "../../option";
import { parsers } from "../../parsers";
import { setOption } from "../../services";
import { ensureListed } from "../shared/lessonEntries";
import { categoryOf, nextCardOrder, sameName } from "../shared/nodes";

export type Move = { kind: "stay" } | { kind: "move"; category: Option<string> } | { kind: "unknown" };

const STAY: Move = { kind: "stay" };
const UNKNOWN: Move = { kind: "unknown" };

export function applyCardPatch(doc: JsonDocument, cardKey: string, patch: CardPatch): boolean {
   const entry = moduleEntry(doc, cardKey);
   if (!entry.some) {
      return false;
   }
   const title = map(option(patch.title), nonEmpty);
   if (title.some) {
      setOption(doc, [cardKey, "title"], title.value);
   }
   const description = map(option(patch.description), nonEmpty);
   if (description.some) {
      setOption(doc, [cardKey, "description"], description.value);
   }
   const color = map(option(patch.color), nonEmpty);
   if (color.some) {
      setOption(doc, [cardKey, "color"], color.value);
   }
   const icon = map(option(patch.icon), nonEmpty);
   if (icon.some) {
      const spec = map(icon.value, (name) => `$(${name})`);
      setOption(doc, [cardKey, "icon"], spec);
   }
   return true;
}

export function moveCardEntry(doc: JsonDocument, cardKey: string, category: Option<string>): boolean {
   const data = doc.data();
   const entry = moduleEntry(doc, cardKey);
   if (!entry.some) {
      return false;
   }
   const current = categoryOf(entry.value);
   if (sameName(current, category)) {
      return false;
   }
   const moving = new Set([cardKey]);
   const order = nextCardOrder(data, category, moving);
   setOption(doc, [cardKey, "category"], category);
   doc.set([cardKey, "order"], order);
   return true;
}

export function shelfOrder(doc: JsonDocument, category: Option<string>): string[] {
   const entries = [...parsers.libraryFile.cards(doc.data())];
   const onShelf = entries.filter(([key, meta]) => !isContentsKey(key) && sameName(categoryOf(meta), category));
   const sorted = onShelf.sort(byOrderThenName);
   return sorted.map(([key]) => key);
}

export function placeCard(doc: JsonDocument, cardKey: string, category: Option<string>, before: Option<string>): boolean {
   const data = doc.data();
   const entry = moduleEntry(doc, cardKey);
   if (!entry.some) {
      return false;
   }
   const siblings = shelfOrder(doc, category).filter((key) => key !== cardKey);
   const wanted = before.some ? siblings.indexOf(before.value) : -1;
   const index = wanted < 0 ? siblings.length : wanted;
   const ordered = [...siblings.slice(0, index), cardKey, ...siblings.slice(index)];
   if (!sameName(categoryOf(entry.value), category)) {
      setOption(doc, [cardKey, "category"], category);
   }
   ordered.forEach((key, position) => {
      const meta = data[key];
      const order = position + 1;
      if (isCardMeta(meta) && meta.order !== order) {
         doc.set([key, "order"], order);
      }
   });
   return true;
}

export function applyLessonPatch(doc: JsonDocument, lesson: Lesson, patch: LessonPatch): boolean {
   const index = ensureListed(doc, lesson);
   if (index < 0) {
      return false;
   }
   const cardKey = lesson.card.key;
   const title = map(option(patch.title), nonEmpty);
   if (title.some) {
      setOption(doc, [cardKey, "lessons", index, "title"], title.value);
   }
   const description = map(option(patch.description), nonEmpty);
   if (description.some) {
      setOption(doc, [cardKey, "lessons", index, "description"], description.value);
   }
   const color = map(option(patch.color), nonEmpty);
   if (color.some) {
      setOption(doc, [cardKey, "lessons", index, "color"], color.value);
   }
   return true;
}

export async function saveCardDetails(ctx: FeatureContext, uri: vscode.Uri, cardKey: string, patch: CardPatch): Promise<void> {
   const move = moveOf(ctx, uri, patch);
   if (move.kind === "unknown") {
      ctx.dialogs.info("That category is no longer in the library.");
      return;
   }
   let found = false;
   const saved = await ctx.library.edit(uri, (doc) => {
      found = applyCardPatch(doc, cardKey, patch);
      if (found && move.kind === "move") {
         moveCardEntry(doc, cardKey, move.category);
      }
   });
   if (saved && !found) {
      ctx.dialogs.info("That module is no longer in the library.");
   }
}

export async function saveLessonDetails(ctx: FeatureContext, uri: vscode.Uri, cardKey: string, lessonName: string, patch: LessonPatch): Promise<void> {
   const lesson = findLesson(ctx, uri, cardKey, lessonName);
   if (!lesson.some) {
      ctx.dialogs.info("That item is no longer in the module.");
      return;
   }
   let found = false;
   const saved = await ctx.library.edit(lesson.value.card.jsonUri, (doc) => {
      found = applyLessonPatch(doc, lesson.value, patch);
   });
   if (saved && !found) {
      ctx.dialogs.info("That item is no longer in the module.");
   }
}

export async function moveCard(ctx: FeatureContext, uri: vscode.Uri, cardKey: string, categoryName: string, before: string): Promise<void> {
   const move = moveTo(ctx, uri, categoryName);
   if (move.kind !== "move") {
      ctx.dialogs.info("That category is no longer in the library.");
      return;
   }
   let found = false;
   const saved = await ctx.library.edit(uri, (doc) => {
      found = placeCard(doc, cardKey, move.category, nonEmpty(before));
   });
   if (saved && !found) {
      ctx.dialogs.info("That module is no longer in the library.");
   }
}

function moduleEntry(doc: JsonDocument, cardKey: string): Option<CardMeta> {
   if (isContentsKey(cardKey)) {
      return none;
   }
   const entries = [...parsers.libraryFile.cards(doc.data())];
   const found = option(entries.find(([key]) => key === cardKey));
   return map(found, ([, meta]) => meta);
}

function byOrderThenName(a: [string, CardMeta], b: [string, CardMeta]): number {
   const orderA = orElse(option(a[1].order), Number.MAX_SAFE_INTEGER);
   const orderB = orElse(option(b[1].order), Number.MAX_SAFE_INTEGER);
   const nameA = path.basename(a[0]);
   const nameB = path.basename(b[0]);
   return orderA - orderB || nameA.localeCompare(nameB);
}

function moveOf(ctx: FeatureContext, uri: vscode.Uri, patch: CardPatch): Move {
   const wanted = option(patch.category);
   return wanted.some ? moveTo(ctx, uri, wanted.value) : STAY;
}

export function moveTo(ctx: FeatureContext, uri: vscode.Uri, wanted: string): Move {
   const name = nonEmpty(wanted);
   if (!name.some) {
      return { kind: "move", category: none };
   }
   const { tree } = ctx;
   const ref = { kind: "category" as const, name: name.value };
   const node = option(resolveShelfRef(uri.fsPath, tree.categories, tree.uncategorized, ref));
   if (!node.some || node.value.kind !== "category") {
      return UNKNOWN;
   }
   const category = some(node.value.category.name);
   return { kind: "move", category };
}

function findLesson(ctx: FeatureContext, uri: vscode.Uri, cardKey: string, lessonName: string): Option<Lesson> {
   const wanted = uri.fsPath.toLowerCase();
   const card = option(ctx.tree.cards.find((candidate) => candidate.jsonUri.fsPath.toLowerCase() === wanted && candidate.key === cardKey));
   if (!card.some) {
      return none;
   }
   return option(card.value.lessons.find((candidate) => candidate.meta.name === lessonName));
}
