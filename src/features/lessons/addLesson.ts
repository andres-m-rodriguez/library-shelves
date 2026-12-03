import * as path from "path";
import * as vscode from "vscode";
import { type Card, isLibraryFile, type Lesson, type LessonMeta, LIBRARY_FILE, type Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { toRelative } from "../../library/files";
import { flatMap, nonEmpty, none, option, some, type Option } from "../../option";
import { EXCLUDE_GLOB } from "../../services";
import { appendLessons } from "./lessonWrites";

type FileItem = vscode.QuickPickItem & { name: string };

export async function addLesson(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const card = ctx.selection.cardOf(node);
   if (!card.some) {
      ctx.dialogs.info("Select a module (or one of its items) in the Library view first.");
      return;
   }
   const items = await candidateFiles(ctx, card.value);
   if (!items.length) {
      ctx.dialogs.info(`Every file next to ${LIBRARY_FILE} is already in ${card.value.name}.`);
      return;
   }
   const folder = virtualFolderOf(ctx.selection.first(node));
   const where = folder.some ? `${card.value.name} / ${folder.value}` : card.value.name;
   const picked = await ctx.dialogs.pickManyInOrder(items, `Add files to ${where} (files from other modules are moved here)`);
   if (!picked.length) {
      return;
   }
   const added: LessonMeta[] = picked.map((item) => (folder.some ? { name: item.name, folder: folder.value } : { name: item.name }));
   if (added.length === 1) {
      const typed = await ctx.dialogs.input({
         prompt: `Title for ${added[0].name} (optional, Escape to skip)`,
         placeHolder: "Shown next to the file name",
      });
      const title = flatMap(typed, nonEmpty);
      if (title.some) {
         added[0].title = title.value;
      }
   }
   await appendLessons(ctx.library, card.value, added);
}

function virtualFolderOf(node: Option<Node>): Option<string> {
   if (!node.some || node.value.kind !== "folder" || node.value.folder.physical) {
      return none;
   }
   return some(node.value.folder.path);
}

async function candidateFiles(ctx: FeatureContext, card: Card): Promise<FileItem[]> {
   const folder = path.dirname(card.jsonUri.fsPath);
   const workspace = option(vscode.workspace.getWorkspaceFolder(card.jsonUri));
   const root = workspace.some ? workspace.value.uri : vscode.Uri.file(folder);
   const relativePattern = new vscode.RelativePattern(root, "**/*");
   const found = await vscode.workspace.findFiles(relativePattern, EXCLUDE_GLOB);

   const skip = new Set([card.uri.fsPath.toLowerCase(), ...card.lessons.map((l) => l.uri.fsPath.toLowerCase())]);
   const owner = new Map<string, Lesson>();
   for (const other of ctx.tree.cards) {
      if (other.jsonUri.fsPath === card.jsonUri.fsPath) {
         for (const lesson of other.lessons) {
            owner.set(lesson.uri.fsPath.toLowerCase(), lesson);
         }
      }
   }

   const cardFolderPrefix = card.uri.fsPath.toLowerCase() + path.sep;
   const insideCardFolder = (lower: string) => card.isFolder && lower.startsWith(cardFolderPrefix);

   const inside: FileItem[] = [];
   const outside: FileItem[] = [];
   for (const uri of found) {
      const lower = uri.fsPath.toLowerCase();
      if (skip.has(lower) || isLibraryFile(lower)) {
         continue;
      }
      const known = option(owner.get(lower));
      const name = known.some ? known.value.meta.name : toRelative(folder, uri.fsPath);
      const ownDescription = insideCardFolder(lower) ? "in this folder" : "";
      const item: FileItem = {
         label: name,
         name,
         description: known.some ? `in ${known.value.card.name}, will move` : ownDescription,
         iconPath: vscode.ThemeIcon.File,
      };
      const bucket = insideCardFolder(lower) ? inside : outside;
      bucket.push(item);
   }
   const byName = (a: FileItem, b: FileItem) => a.name.localeCompare(b.name, [], { numeric: true });
   return [...inside.sort(byName), ...outside.sort(byName)];
}
