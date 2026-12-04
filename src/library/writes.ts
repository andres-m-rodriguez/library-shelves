import type * as vscode from "vscode";
import { BACKGROUND_KEY, CATEGORIES_KEY, FILE_TYPES_KEY, GRAPH_KEY, SCHEMA_KEY, type Card, type Category, type FolderMeta, type Lesson, type LessonFolder, type LessonMeta } from "../contracts";
import { contentsCategory, isContentsKey, normalizeFolderPath } from "./cardContents";
import { isCardMeta, isCategoryMeta, openForEdit, type JsonDocument } from "./jsonDocument";

export type FolderValues = Map<string, string>;

export function ensureCardEntry(doc: JsonDocument, cardKey: string): boolean {
   const existing = doc.data()[cardKey];
   if (isCardMeta(existing)) {
      return true;
   }
   if (existing !== undefined || !isContentsKey(cardKey)) {
      return false;
   }
   const category = contentsCategory(cardKey);
   const entry = category ? { category } : {};
   doc.set([cardKey], entry);
   return true;
}

export function ensureFolderEntry(doc: JsonDocument, cardKey: string, folderPath: string): number {
   ensureCardEntry(doc, cardKey);
   const card = doc.data()[cardKey];
   if (!isCardMeta(card)) {
      return -1;
   }
   const folders = card.folders ?? [];
   const wanted = folderPath.toLowerCase();
   const index = folders.findIndex((folder) => normalizeFolderPath(folder.name).toLowerCase() === wanted);
   if (index >= 0) {
      return index;
   }
   doc.set([cardKey, "folders", -1], { name: folderPath });
   return folders.length;
}

export function ensureLessonEntry(doc: JsonDocument, cardKey: string, name: string): number {
   ensureCardEntry(doc, cardKey);
   const card = doc.data()[cardKey];
   if (!isCardMeta(card)) {
      return -1;
   }
   const lessons = card.lessons ?? [];
   const index = lessons.findIndex((lesson) => lesson.name === name);
   if (index >= 0) {
      return index;
   }
   doc.set([cardKey, "lessons", -1], { name });
   return lessons.length;
}

export async function writeLessonOrder(jsonUri: vscode.Uri, cardKey: string, orderedNames: string[], folderValues?: FolderValues): Promise<void> {
   const opened = await openForEdit(jsonUri);
   if (!opened) {
      return;
   }
   const { doc, data } = opened;
   const wanted = new Set(orderedNames);
   const pool = new Map<string, LessonMeta>();

   for (const [key, value] of Object.entries(data)) {
      if (key === SCHEMA_KEY || key === CATEGORIES_KEY || key === FILE_TYPES_KEY || key === BACKGROUND_KEY || key === GRAPH_KEY || !isCardMeta(value) || !value.lessons) {
         continue;
      }
      for (const lesson of value.lessons) {
         if (wanted.has(lesson.name)) {
            pool.set(lesson.name, lesson);
         }
      }
      if (key !== cardKey) {
         const kept = value.lessons.filter((l) => !wanted.has(l.name));
         if (kept.length !== value.lessons.length) {
            doc.set([key, "lessons"], kept);
         }
      }
   }

   const lessons = orderedNames.map((name, i) => {
      const lesson: LessonMeta = { ...(pool.get(name) ?? { name }), name, order: i + 1 };
      const folder = folderValues?.get(name);
      if (folder !== undefined) {
         delete lesson.folder;
         if (folder) {
            lesson.folder = folder;
         }
      }
      return lesson;
   });
   const own = data[cardKey];
   const hidden = isCardMeta(own) ? (own.lessons ?? []).filter((lesson) => lesson.hidden === true && !wanted.has(lesson.name)) : [];
   lessons.push(...hidden);
   const hasEntry = isCardMeta(data[cardKey]) || ensureCardEntry(doc, cardKey);
   if (hasEntry) {
      doc.set([cardKey, "lessons"], lessons);
   } else {
      doc.set([cardKey], { lessons });
   }
   await doc.save();
}

export async function writeFolderEntries(jsonUri: vscode.Uri, cardKey: string, entries: FolderMeta[]): Promise<void> {
   const opened = await openForEdit(jsonUri);
   if (!opened) {
      return;
   }
   const { doc } = opened;
   if (!ensureCardEntry(doc, cardKey)) {
      return;
   }
   for (const entry of entries) {
      doc.set([cardKey, "folders", -1], entry);
   }
   await doc.save();
}

export async function writeCardOrder(jsonUri: vscode.Uri, category: string | undefined, orderedKeys: string[]): Promise<void> {
   const opened = await openForEdit(jsonUri);
   if (!opened) {
      return;
   }
   const { doc, data } = opened;
   orderedKeys.forEach((key, i) => {
      if (isCardMeta(data[key])) {
         doc.set([key, "order"], i + 1);
         doc.set([key, "category"], category);
      } else {
         doc.set([key], category ? { category, order: i + 1 } : { order: i + 1 });
      }
   });
   await doc.save();
}

export async function writeCategoryOrder(jsonUri: vscode.Uri, orderedNames: string[]): Promise<void> {
   const opened = await openForEdit(jsonUri);
   if (!opened) {
      return;
   }
   const block = opened.data[CATEGORIES_KEY];
   const declared = isCategoryMeta(block) ? Object.keys(block as Record<string, unknown>) : [];
   orderedNames.forEach((name, i) => {
      const existing = declared.find((k) => k.trim().toLowerCase() === name.toLowerCase());
      opened.doc.set([CATEGORIES_KEY, existing ?? name, "order"], i + 1);
   });
   await opened.doc.save();
}

export async function writeLessonDate(lesson: Lesson, date: string): Promise<void> {
   const opened = await openForEdit(lesson.card.jsonUri);
   if (!opened) {
      return;
   }
   const index = ensureLessonEntry(opened.doc, lesson.card.key, lesson.meta.name);
   if (index < 0) {
      return;
   }
   opened.doc.set([lesson.card.key, "lessons", index, "date"], date);
   await opened.doc.save();
}

export async function writeCardIcon(card: Card, icon: string | undefined): Promise<void> {
   const opened = await openForEdit(card.jsonUri);
   if (!opened) {
      return;
   }
   opened.doc.set([card.key, "icon"], icon);
   await opened.doc.save();
}

export async function writeFolderIcon(folder: LessonFolder, icon: string | undefined): Promise<void> {
   const opened = await openForEdit(folder.card.jsonUri);
   if (!opened) {
      return;
   }
   const index = ensureFolderEntry(opened.doc, folder.card.key, folder.path);
   if (index < 0) {
      return;
   }
   opened.doc.set([folder.card.key, "folders", index, "icon"], icon);
   await opened.doc.save();
}

export async function writeCategoryIcon(category: Category, icon: string | undefined): Promise<void> {
   const opened = await openForEdit(category.jsonUri);
   if (!opened) {
      return;
   }
   const block = opened.data[CATEGORIES_KEY];
   const existingName = isCategoryMeta(block)
      ? Object.keys(block as Record<string, unknown>).find((k) => k.trim().toLowerCase() === category.name.toLowerCase())
      : undefined;
   opened.doc.set([CATEGORIES_KEY, existingName ?? category.name, "icon"], icon);
   await opened.doc.save();
}
