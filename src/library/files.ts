import * as path from "path";
import * as vscode from "vscode";
import { BACKGROUND_KEY, CATEGORIES_KEY, FILE_TYPES_KEY, GRAPH_KEY, LIBRARY_GLOB, SCHEMA_KEY } from "../contracts";
import { parsers } from "../parsers";
import { JsonDocument, isCardMeta, type OpenedDocument } from "./jsonDocument";

export type Rename = { readonly oldUri: vscode.Uri; readonly newUri: vscode.Uri };

export async function statOrUndefined(uri: vscode.Uri): Promise<vscode.FileStat | undefined> {
   try {
      return await vscode.workspace.fs.stat(uri);
   } catch {
      return undefined;
   }
}

export async function exists(uri: vscode.Uri): Promise<boolean> {
   try {
      await vscode.workspace.fs.stat(uri);
      return true;
   } catch {
      return false;
   }
}

export async function isDirectory(uri: vscode.Uri): Promise<boolean> {
   try {
      const stat = await vscode.workspace.fs.stat(uri);
      return (stat.type & vscode.FileType.Directory) !== 0;
   } catch {
      return false;
   }
}

export async function listFolders(root: vscode.Uri, skip: Set<string>): Promise<vscode.Uri[]> {
   const found: vscode.Uri[] = [];
   let entries: [string, vscode.FileType][];
   try {
      entries = await vscode.workspace.fs.readDirectory(root);
   } catch {
      return found;
   }
   for (const [name, type] of entries) {
      const directory = (type & vscode.FileType.Directory) !== 0;
      if (!directory || skip.has(name.toLowerCase())) {
         continue;
      }
      const child = vscode.Uri.joinPath(root, name);
      found.push(child);
      const nested = await listFolders(child, skip);
      found.push(...nested);
   }
   return found;
}

export function toRelative(folder: string, absolute: string): string {
   return parsers.fileName.toRelative(folder, absolute);
}

export async function applyRenames(renames: readonly Rename[]): Promise<void> {
   const jsonFiles = await vscode.workspace.findFiles(LIBRARY_GLOB, "**/node_modules/**");
   for (const jsonUri of jsonFiles) {
      const folder = path.dirname(jsonUri.fsPath);
      let opened: OpenedDocument;
      try {
         const doc = await JsonDocument.open(jsonUri);
         opened = { doc, data: doc.data() };
      } catch {
         continue;
      }
      const { doc, data } = opened;
      let changed = false;

      for (const [key, value] of Object.entries(data)) {
         if (key === SCHEMA_KEY || key === CATEGORIES_KEY || key === FILE_TYPES_KEY || key === BACKGROUND_KEY || key === GRAPH_KEY || !isCardMeta(value)) {
            continue;
         }
         value.lessons?.forEach((lesson, i) => {
            const moved = relocate(path.resolve(folder, lesson.name), renames);
            if (moved) {
               doc.set([key, "lessons", i, "name"], toRelative(folder, moved));
               changed = true;
            }
            const dependsOn = lesson.dependsOn ?? [];
            const renamed = dependsOn.map((name) => {
               const target = relocate(path.resolve(folder, name), renames);
               return target ? toRelative(folder, target) : name;
            });
            if (renamed.some((name, at) => name !== dependsOn[at])) {
               doc.set([key, "lessons", i, "dependsOn"], renamed);
               changed = true;
            }
         });
         value.folders?.forEach((entry, i) => {
            if (typeof entry.path !== "string") {
               return;
            }
            const moved = relocate(path.resolve(folder, entry.path), renames);
            if (moved) {
               doc.set([key, "folders", i, "path"], toRelative(folder, moved));
               changed = true;
            }
         });
         // Dependencies name other cards by their path, so they follow a renamed card too.
         const dependsOn: unknown[] = Array.isArray(value.dependsOn) ? value.dependsOn : [];
         dependsOn.forEach((dependency, i) => {
            const moved = typeof dependency === "string" ? relocate(path.resolve(folder, dependency), renames) : undefined;
            if (moved) {
               doc.set([key, "dependsOn", i], toRelative(folder, moved));
               changed = true;
            }
         });
         const movedCard = relocate(path.resolve(folder, key), renames);
         if (movedCard) {
            const fresh = doc.data()[key];
            doc.remove([key]);
            doc.set([toRelative(folder, movedCard)], fresh);
            changed = true;
         }
      }

      if (changed) {
         await doc.save();
      }
   }
}

function relocate(absolute: string, renames: readonly Rename[]): string | undefined {
   const target = absolute.toLowerCase();
   for (const rename of renames) {
      const oldPath = rename.oldUri.fsPath;
      const oldLower = oldPath.toLowerCase();
      if (target === oldLower) {
         return rename.newUri.fsPath;
      }
      if (target.startsWith(oldLower + path.sep)) {
         return path.join(rename.newUri.fsPath, absolute.slice(oldPath.length + 1));
      }
   }
   return undefined;
}
