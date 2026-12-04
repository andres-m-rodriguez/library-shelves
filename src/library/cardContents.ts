import * as path from "path";
import * as vscode from "vscode";
import { CONTENTS_PREFIX, isLibraryFile, type Card, type Category, type Lesson, type LessonFolder, type LessonMeta } from "../contracts";
import { dayKey } from "../dates";
import { statOrUndefined, toRelative } from "./files";

export const ROOT_FOLDER = "/";
export const SKIPPED_FOLDERS = new Set(["node_modules", "bin", "obj", ".git"]);

export interface Claims {
   cards: Set<string>;
   listed: Set<string>;
}

interface Ordered {
   uri: vscode.Uri;
   meta: { order?: number };
}

interface FoundFile {
   uri: vscode.Uri;
   folderPath: string;
}

export function pathKey(fsPath: string): string {
   return fsPath.replace(/\\/g, "/").toLowerCase();
}

export function isContentsKey(key: string): boolean {
   return key.startsWith(CONTENTS_PREFIX);
}

export function contentsKey(categoryName: string): string {
   return `${CONTENTS_PREFIX}${categoryName.trim()}`;
}

export function contentsCategory(key: string): string {
   return isContentsKey(key) ? key.slice(CONTENTS_PREFIX.length).trim() : "";
}

export function categoryLessonCount(category: Category): number {
   const own = category.contents ? category.contents.lessons.length : 0;
   return category.cards.reduce((sum, card) => sum + card.lessons.length, own);
}

export function normalizeFolderPath(text: string): string {
   const segments = text.split(/[\\/]/).map((segment) => segment.trim());
   return segments.filter((segment) => segment !== "").join("/");
}

export function childUri(base: vscode.Uri, relative: string): vscode.Uri {
   const segments = relative.split(/[\\/]/).filter((segment) => segment !== "");
   return vscode.Uri.joinPath(base, ...segments);
}

export function isSkippedFolder(name: string): boolean {
   return name.startsWith(".") || SKIPPED_FOLDERS.has(name.toLowerCase());
}

export function byOrderThenName(a: Ordered, b: Ordered): number {
   const orderA = a.meta.order ?? Number.MAX_SAFE_INTEGER;
   const orderB = b.meta.order ?? Number.MAX_SAFE_INTEGER;
   if (orderA !== orderB) {
      return orderA - orderB;
   }
   return path.basename(a.uri.fsPath).localeCompare(path.basename(b.uri.fsPath), [], { numeric: true });
}

export function allFolders(card: Card): LessonFolder[] {
   const found: LessonFolder[] = [];
   const visit = (folders: LessonFolder[]): void => {
      for (const folder of folders) {
         found.push(folder);
         visit(folder.folders);
      }
   };
   visit(card.folders);
   return found;
}

export function findFolder(card: Card, folderPath: string): LessonFolder | undefined {
   const wanted = folderPath.toLowerCase();
   return allFolders(card).find((folder) => folder.path.toLowerCase() === wanted);
}

export function residentFolder(card: Card, file: vscode.Uri): LessonFolder | undefined {
   const parentKey = pathKey(path.dirname(file.fsPath));
   return allFolders(card).find((folder) => folder.physical && folder.uri !== undefined && pathKey(folder.uri.fsPath) === parentKey);
}

export function rootFolderValue(card: Card, file: vscode.Uri): string {
   return residentFolder(card, file) ? ROOT_FOLDER : "";
}

export function rootLessons(card: Card): Lesson[] {
   return card.lessons.filter((lesson) => lesson.folderPath === "");
}

export function lessonCount(folder: LessonFolder): number {
   return folder.folders.reduce((sum, child) => sum + lessonCount(child), folder.lessons.length);
}

export function isInside(folderPath: string, ancestorPath: string): boolean {
   const inner = folderPath.toLowerCase();
   const outer = ancestorPath.toLowerCase();
   return inner === outer || inner.startsWith(`${outer}/`);
}

export function scannedDirectories(card: Card): string[] {
   const own = card.isFolder ? [pathKey(card.uri.fsPath)] : [];
   const physical = allFolders(card).filter((folder) => folder.physical && folder.uri !== undefined);
   const nested = physical.map((folder) => pathKey((folder.uri as vscode.Uri).fsPath));
   return [...own, ...nested];
}

class ContentsBuilder {
   readonly roots: LessonFolder[] = [];
   readonly files: FoundFile[] = [];
   readonly directories = new Map<string, string>();
   private readonly folders = new Map<string, LessonFolder>();

   constructor(private readonly card: Card) {}

   ensure(folderPath: string): LessonFolder {
      const segments = folderPath.split("/");
      let parent: LessonFolder | undefined;
      let prefix = "";
      for (const segment of segments) {
         prefix = prefix ? `${prefix}/${segment}` : segment;
         const key = prefix.toLowerCase();
         let folder = this.folders.get(key);
         if (!folder) {
            folder = {
               name: segment,
               path: prefix,
               card: this.card,
               meta: { name: prefix },
               declared: false,
               physical: false,
               exists: true,
               folders: [],
               lessons: [],
            };
            this.folders.set(key, folder);
            const siblings = parent ? parent.folders : this.roots;
            siblings.push(folder);
         }
         parent = folder;
      }
      return parent as LessonFolder;
   }

   async scan(directory: vscode.Uri, folderPath: string): Promise<boolean> {
      const key = pathKey(directory.fsPath);
      if (this.directories.has(key)) {
         return true;
      }
      let entries: [string, vscode.FileType][];
      try {
         entries = await vscode.workspace.fs.readDirectory(directory);
      } catch {
         return false;
      }
      this.directories.set(key, folderPath);
      for (const [name, type] of entries) {
         const child = vscode.Uri.joinPath(directory, name);
         const isDirectory = (type & vscode.FileType.Directory) !== 0;
         const isLink = (type & vscode.FileType.SymbolicLink) !== 0;
         if (!isDirectory) {
            this.files.push({ uri: child, folderPath });
            continue;
         }
         const childKey = pathKey(child.fsPath);
         if (isLink || isSkippedFolder(name) || this.directories.has(childKey)) {
            continue;
         }
         const childPath = folderPath ? `${folderPath}/${name}` : name;
         const folder = this.ensure(childPath);
         folder.physical = true;
         folder.uri = child;
         folder.exists = await this.scan(child, folder.path);
      }
      return true;
   }

   all(): LessonFolder[] {
      return [...this.folders.values()];
   }
}

export async function buildCardContents(card: Card, claims: Claims): Promise<void> {
   const jsonFolder = path.dirname(card.jsonUri.fsPath);
   const jsonFolderUri = vscode.Uri.file(jsonFolder);
   const builder = new ContentsBuilder(card);

   for (const meta of card.meta.folders ?? []) {
      const folderPath = normalizeFolderPath(meta.name);
      if (!folderPath) {
         continue;
      }
      const folder = builder.ensure(folderPath);
      folder.meta = meta;
      folder.declared = true;
      if (typeof meta.path === "string" && meta.path.trim()) {
         folder.physical = true;
         folder.uri = childUri(jsonFolderUri, meta.path);
      }
   }
   for (const folder of builder.all()) {
      if (folder.physical && folder.uri) {
         folder.exists = await builder.scan(folder.uri, folder.path);
      }
   }
   if (card.isFolder) {
      await builder.scan(card.uri, "");
   }

   const lessons: Lesson[] = [];
   const taken = new Set<string>();
   for (const meta of card.meta.lessons ?? []) {
      const uri = childUri(jsonFolderUri, meta.name);
      const key = pathKey(uri.fsPath);
      taken.add(key);
      if (meta.hidden === true) {
         continue;
      }
      const stat = await statOrUndefined(uri);
      const parentKey = pathKey(path.dirname(uri.fsPath));
      const scannedPath = builder.directories.get(parentKey);
      const explicit = normalizeFolderPath(meta.folder ?? "");
      const atRoot = meta.folder?.trim() === ROOT_FOLDER;
      const inherited = atRoot ? "" : scannedPath ?? "";
      const folderPath = explicit ? builder.ensure(explicit).path : inherited;
      const day = meta.date ?? dayKey(stat?.mtime ?? 0);
      const discovered = scannedPath !== undefined && !!stat;
      lessons.push({ uri, exists: !!stat, listed: true, discovered, folderPath, meta, card, day });
   }

   for (const file of builder.files) {
      const key = pathKey(file.uri.fsPath);
      const isLibrary = isLibraryFile(file.uri.fsPath);
      if (isLibrary || taken.has(key) || claims.cards.has(key) || claims.listed.has(key)) {
         continue;
      }
      const stat = await statOrUndefined(file.uri);
      const meta: LessonMeta = { name: toRelative(jsonFolder, file.uri.fsPath) };
      const day = dayKey(stat?.mtime ?? 0);
      lessons.push({ uri: file.uri, exists: true, listed: false, discovered: true, folderPath: file.folderPath, meta, card, day });
   }

   lessons.sort(byOrderThenName);
   for (const folder of builder.all()) {
      folder.lessons = lessons.filter((lesson) => lesson.folderPath === folder.path);
      folder.folders.sort(byFolderOrder);
   }
   builder.roots.sort(byFolderOrder);
   card.lessons = lessons;
   card.folders = builder.roots;
}

function byFolderOrder(a: LessonFolder, b: LessonFolder): number {
   const orderA = a.meta.order ?? Number.MAX_SAFE_INTEGER;
   const orderB = b.meta.order ?? Number.MAX_SAFE_INTEGER;
   return orderA - orderB || a.name.localeCompare(b.name, [], { numeric: true });
}
