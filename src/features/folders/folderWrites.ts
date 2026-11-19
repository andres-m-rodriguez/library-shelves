import type { FolderMeta, LessonFolder } from "../../contracts";
import { isInside, normalizeFolderPath } from "../../library/cardContents";
import type { JsonDocument } from "../../library/jsonDocument";
import { ensureCardEntry, ensureFolderEntry, ensureLessonEntry } from "../../library/writes";
import { option, orElse } from "../../option";
import { parsers } from "../../parsers";
import type { Data } from "../../services";
import type { Library } from "../../services/library";

const INVALID_SEGMENT_CHARS = /[:*?"<>|]/;

export function joinFolderPath(parent: string, name: string): string {
   const child = normalizeFolderPath(name);
   return parent ? `${parent}/${child}` : child;
}

export function parentPathOf(folderPath: string): string {
   const cut = folderPath.lastIndexOf("/");
   return cut < 0 ? "" : folderPath.slice(0, cut);
}

export function validateFolderName(value: string, allowNesting: boolean): string {
   const normalized = normalizeFolderPath(value);
   if (!normalized) {
      return "Name cannot be empty";
   }
   if (INVALID_SEGMENT_CHARS.test(normalized)) {
      return "A folder name cannot contain the characters : * ? \" < > |";
   }
   if (!allowNesting && normalized.includes("/")) {
      return "A single name, without / or \\";
   }
   return "";
}

export function folderIndex(data: Data, cardKey: string, folderPath: string): number {
   const card = data[cardKey];
   if (!parsers.libraryFile.isCardMeta(card)) {
      return -1;
   }
   const folders = orElse(option(card.folders), []);
   const wanted = folderPath.toLowerCase();
   return folders.findIndex((folder) => normalizeFolderPath(folder.name).toLowerCase() === wanted);
}

export async function listFolder(library: Library, folder: LessonFolder): Promise<boolean> {
   if (folder.declared) {
      return true;
   }
   let index = -1;
   const saved = await library.edit(folder.card.jsonUri, (doc) => {
      index = ensureFolderEntry(doc, folder.card.key, folder.path);
   });
   return saved && index >= 0;
}

export function addFolderEntry(doc: JsonDocument, cardKey: string, meta: FolderMeta): boolean {
   if (!ensureCardEntry(doc, cardKey)) {
      return false;
   }
   doc.set([cardKey, "folders", -1], meta);
   return true;
}

export function renameFolderEntries(doc: JsonDocument, cardKey: string, oldPath: string, newPath: string): void {
   const card = doc.data()[cardKey];
   if (!parsers.libraryFile.isCardMeta(card)) {
      return;
   }
   const folders = orElse(option(card.folders), []);
   folders.forEach((folder, i) => {
      const current = normalizeFolderPath(folder.name);
      if (isInside(current, oldPath)) {
         const renamed = `${newPath}${current.slice(oldPath.length)}`;
         doc.set([cardKey, "folders", i, "name"], renamed);
      }
   });
   const lessons = orElse(option(card.lessons), []);
   lessons.forEach((lesson, i) => {
      const current = normalizeFolderPath(orElse(option(lesson.folder), ""));
      if (current && isInside(current, oldPath)) {
         const renamed = `${newPath}${current.slice(oldPath.length)}`;
         doc.set([cardKey, "lessons", i, "folder"], renamed);
      }
   });
}

export function removeFolderEntries(doc: JsonDocument, cardKey: string, folderPath: string): number {
   const card = doc.data()[cardKey];
   if (!parsers.libraryFile.isCardMeta(card)) {
      return 0;
   }
   let moved = 0;
   const lessons = orElse(option(card.lessons), []);
   lessons.forEach((lesson, i) => {
      const current = normalizeFolderPath(orElse(option(lesson.folder), ""));
      if (current && isInside(current, folderPath)) {
         doc.remove([cardKey, "lessons", i, "folder"]);
         moved += 1;
      }
   });
   const folders = orElse(option(card.folders), []);
   const inside = folders.map((folder, i) => (isInside(normalizeFolderPath(folder.name), folderPath) ? i : -1)).filter((i) => i >= 0);
   if (inside.length && inside.length === folders.length) {
      doc.remove([cardKey, "folders"]);
      return moved;
   }
   for (const index of [...inside].reverse()) {
      doc.remove([cardKey, "folders", index]);
   }
   return moved;
}

export function setLessonFolder(doc: JsonDocument, cardKey: string, names: string[], folderPath: string): number {
   let changed = 0;
   for (const name of names) {
      const index = ensureLessonEntry(doc, cardKey, name);
      if (index < 0) {
         continue;
      }
      if (folderPath) {
         doc.set([cardKey, "lessons", index, "folder"], folderPath);
      } else {
         doc.remove([cardKey, "lessons", index, "folder"]);
      }
      changed += 1;
   }
   return changed;
}
