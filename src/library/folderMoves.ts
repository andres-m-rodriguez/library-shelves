import * as path from "path";
import * as vscode from "vscode";
import type { Card, FolderMeta, LessonFolder, LessonMeta } from "../contracts";
import { childUri, findFolder, isInside, normalizeFolderPath, pathKey } from "./cardContents";
import { isCardMeta, openForEdit, type JsonDocument } from "./jsonDocument";
import { ensureCardEntry, ensureFolderEntry } from "./writes";

export interface FolderTransfer {
   fromKey: string;
   toKey: string;
   oldPath: string;
   newPath: string;
   lessonNames: Set<string>;
   keepParent: string;
}

export interface FolderPlan {
   transfers: FolderTransfer[];
   problems: string[];
}

export function planFolderMoves(folders: LessonFolder[], card: Card, parentPath: string): FolderPlan {
   const plan: FolderPlan = { transfers: [], problems: [] };
   const planned = new Set<string>();
   for (const folder of folders) {
      const sameCard = isSameCard(folder.card, card);
      const newPath = parentPath ? `${parentPath}/${folder.name}` : folder.name;
      const intoItself = sameCard && isInside(parentPath, folder.path);
      const unmoved = sameCard && newPath.toLowerCase() === folder.path.toLowerCase();
      if (intoItself || unmoved) {
         continue;
      }
      if (folder.card.jsonUri.fsPath !== card.jsonUri.fsPath) {
         plan.problems.push(`${folder.name} lives in a different library file. Move it by hand.`);
         continue;
      }
      if (isFixedOnDisk(folder, sameCard)) {
         plan.problems.push(`${folder.name} is a directory inside a folder the library shows. Move it in the Explorer instead.`);
         continue;
      }
      if (findFolder(card, newPath) || planned.has(newPath.toLowerCase())) {
         plan.problems.push(`${card.name} already has a folder named ${newPath}. Rename one of them first.`);
         continue;
      }
      planned.add(newPath.toLowerCase());
      plan.transfers.push({
         fromKey: folder.card.key,
         toKey: card.key,
         oldPath: folder.path,
         newPath,
         lessonNames: lessonNamesIn(folder),
         keepParent: impliedParent(folder),
      });
   }
   return plan;
}

export async function writeFolderMoves(jsonUri: vscode.Uri, transfers: FolderTransfer[]): Promise<void> {
   const opened = await openForEdit(jsonUri);
   if (!opened) {
      return;
   }
   for (const transfer of transfers) {
      transferFolder(opened.doc, transfer);
   }
   await opened.doc.save();
}

function transferFolder(doc: JsonDocument, transfer: FolderTransfer): void {
   const { fromKey, toKey, oldPath, newPath, lessonNames, keepParent } = transfer;
   if (!ensureCardEntry(doc, toKey)) {
      return;
   }
   ensureFolderEntry(doc, fromKey, oldPath);
   if (keepParent) {
      ensureFolderEntry(doc, fromKey, keepParent);
   }
   const source = doc.data()[fromKey];
   if (!isCardMeta(source)) {
      return;
   }
   const isMovingFolder = (folder: FolderMeta): boolean => isInside(normalizeFolderPath(folder.name), oldPath);
   const isMovingLesson = (lesson: LessonMeta): boolean => {
      const explicit = normalizeFolderPath(lesson.folder ?? "");
      return explicit ? isInside(explicit, oldPath) : lessonNames.has(lesson.name);
   };
   const relocate = (current: string): string => `${newPath}${normalizeFolderPath(current).slice(oldPath.length)}`;
   const folders = source.folders ?? [];
   const lessons = source.lessons ?? [];

   if (fromKey === toKey) {
      folders.forEach((folder, i) => {
         if (isMovingFolder(folder)) {
            doc.set([fromKey, "folders", i, "name"], relocate(folder.name));
         }
      });
      lessons.forEach((lesson, i) => {
         if (isMovingLesson(lesson) && normalizeFolderPath(lesson.folder ?? "")) {
            doc.set([fromKey, "lessons", i, "folder"], relocate(lesson.folder ?? ""));
         }
      });
      return;
   }

   const movedFolders = folders.filter(isMovingFolder).map((folder) => ({ ...folder, name: relocate(folder.name) }));
   const movedLessons = lessons.filter(isMovingLesson).map((lesson) => {
      const explicit = normalizeFolderPath(lesson.folder ?? "");
      return explicit ? { ...lesson, folder: relocate(explicit) } : lesson;
   });
   removeEntries(doc, fromKey, "folders", folders, isMovingFolder);
   removeEntries(doc, fromKey, "lessons", lessons, isMovingLesson);

   const movedNames = new Set(movedLessons.map((lesson) => lesson.name));
   const target = doc.data()[toKey];
   const targetLessons = isCardMeta(target) ? target.lessons ?? [] : [];
   removeEntries(doc, toKey, "lessons", targetLessons, (lesson) => movedNames.has(lesson.name));
   for (const folder of movedFolders) {
      doc.set([toKey, "folders", -1], folder);
   }
   for (const lesson of movedLessons) {
      doc.set([toKey, "lessons", -1], lesson);
   }
}

function removeEntries<T>(doc: JsonDocument, cardKey: string, field: "folders" | "lessons", entries: T[], leaves: (entry: T) => boolean): void {
   const indexes = entries.map((entry, i) => (leaves(entry) ? i : -1)).filter((i) => i >= 0);
   if (!indexes.length) {
      return;
   }
   if (indexes.length === entries.length) {
      doc.remove([cardKey, field]);
      return;
   }
   for (const index of indexes.reverse()) {
      doc.remove([cardKey, field, index]);
   }
}

function isSameCard(a: Card, b: Card): boolean {
   return a.key === b.key && a.jsonUri.fsPath === b.jsonUri.fsPath;
}

function isFixedOnDisk(folder: LessonFolder, sameCard: boolean): boolean {
   if (!folder.physical) {
      return false;
   }
   if (!folder.meta.path || !folder.uri) {
      return true;
   }
   const { card } = folder;
   const directory = pathKey(folder.uri.fsPath);
   return !sameCard && card.isFolder && directory.startsWith(`${pathKey(card.uri.fsPath)}/`);
}

function impliedParent(folder: LessonFolder): string {
   const cut = folder.path.lastIndexOf("/");
   if (cut < 0) {
      return "";
   }
   const parent = findFolder(folder.card, folder.path.slice(0, cut));
   return parent && !parent.physical && !parent.declared ? parent.path : "";
}

function subtree(folder: LessonFolder): LessonFolder[] {
   return [folder, ...folder.folders.flatMap(subtree)];
}

function lessonNamesIn(folder: LessonFolder): Set<string> {
   const inside = subtree(folder);
   const shown = inside.flatMap((child) => child.lessons.map((lesson) => lesson.meta.name));
   const directories = new Set(inside.flatMap((child) => (child.physical && child.uri ? [pathKey(child.uri.fsPath)] : [])));
   const jsonFolder = path.dirname(folder.card.jsonUri.fsPath);
   const jsonFolderUri = vscode.Uri.file(jsonFolder);
   const hidden = (folder.card.meta.lessons ?? []).filter((lesson) => {
      const uri = childUri(jsonFolderUri, lesson.name);
      const parentKey = pathKey(path.dirname(uri.fsPath));
      return lesson.hidden === true && directories.has(parentKey);
   });
   return new Set([...shown, ...hidden.map((lesson) => lesson.name)]);
}
