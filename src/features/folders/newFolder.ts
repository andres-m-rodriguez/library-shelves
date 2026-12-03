import * as path from "path";
import * as vscode from "vscode";
import type { Card, Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { findFolder, pathKey } from "../../library/cardContents";
import { exists, toRelative } from "../../library/files";
import { ensureFolderEntry } from "../../library/writes";
import { option, type Option } from "../../option";
import { addFolderEntry, joinFolderPath, validateFolderName } from "./folderWrites";

type KindItem = vscode.QuickPickItem & ({ role: "virtual" } | { role: "createDirectory" } | { role: "existingDirectory" });

const KINDS: KindItem[] = [
   { role: "virtual", label: "$(folder) Virtual folder", description: "only in the library file, groups items without moving any file" },
   { role: "createDirectory", label: "$(new-folder) New folder on disk", description: "creates a directory; the files in it become items" },
   { role: "existingDirectory", label: "$(folder-opened) Existing folder on disk", description: "pick a directory; the files in it become items" },
];

interface Place {
   card: Card;
   parent: string;
}

export async function newFolder(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const card = ctx.selection.cardOf(node);
   if (!card.some) {
      ctx.dialogs.info("Select a module, or something inside one, in the Library view first.");
      return;
   }
   const place: Place = { card: card.value, parent: parentOf(ctx.selection.first(node)) };
   const where = place.parent ? `${card.value.name} / ${place.parent}` : card.value.name;
   const choice = await ctx.dialogs.pick(KINDS, { placeHolder: `What kind of folder in ${where}?`, matchOnDescription: true });
   if (!choice.some) {
      return;
   }
   switch (choice.value.role) {
      case "virtual":
         return newVirtualFolder(ctx, place);
      case "createDirectory":
         return newDirectory(ctx, place);
      case "existingDirectory":
         return existingDirectory(ctx, place);
   }
}

function parentOf(node: Option<Node>): string {
   if (!node.some) {
      return "";
   }
   switch (node.value.kind) {
      case "folder":
         return node.value.folder.path;
      case "lesson":
         return node.value.lesson.folderPath;
      default:
         return "";
   }
}

function takenMessage(place: Place, value: string): string {
   const full = joinFolderPath(place.parent, value);
   const taken = option(findFolder(place.card, full));
   return taken.some ? `${full} already exists in ${place.card.name}` : "";
}

async function newVirtualFolder(ctx: FeatureContext, place: Place): Promise<void> {
   const typed = await ctx.dialogs.input({
      prompt: `Name of the new virtual folder in ${place.card.name}. Use / to nest, for example Exercises/Basics`,
      placeHolder: "Exercises",
      validateInput: (value) => validateFolderName(value, true) || takenMessage(place, value),
   });
   if (!typed.some) {
      return;
   }
   const full = joinFolderPath(place.parent, typed.value);
   let index = -1;
   await ctx.library.edit(place.card.jsonUri, (doc) => {
      index = ensureFolderEntry(doc, place.card.key, full);
   });
   if (index >= 0) {
      ctx.dialogs.status(`added folder ${full} to ${place.card.name}`);
   }
}

function directoryBase(place: Place): vscode.Uri {
   const parent = option(findFolder(place.card, place.parent));
   if (place.parent && parent.some && parent.value.physical) {
      const uri = option(parent.value.uri);
      if (uri.some) {
         return uri.value;
      }
   }
   if (place.card.isFolder) {
      return place.card.uri;
   }
   const jsonFolder = path.dirname(place.card.jsonUri.fsPath);
   return vscode.Uri.file(jsonFolder);
}

function isScannedAt(place: Place, base: vscode.Uri): boolean {
   const baseKey = pathKey(base.fsPath);
   if (!place.parent) {
      return place.card.isFolder && baseKey === pathKey(place.card.uri.fsPath);
   }
   const parent = option(findFolder(place.card, place.parent));
   if (!parent.some || !parent.value.physical) {
      return false;
   }
   const parentUri = option(parent.value.uri);
   return parentUri.some && pathKey(parentUri.value.fsPath) === baseKey;
}

async function newDirectory(ctx: FeatureContext, place: Place): Promise<void> {
   const base = directoryBase(place);
   const typed = await ctx.dialogs.input({
      prompt: `Name of the new folder. It is created in ${base.fsPath}`,
      placeHolder: "Exercises",
      validateInput: async (value) => {
         const invalid = validateFolderName(value, false) || takenMessage(place, value);
         if (invalid) {
            return invalid;
         }
         const candidate = vscode.Uri.joinPath(base, value.trim());
         const alreadyThere = await exists(candidate);
         return alreadyThere ? `${value.trim()} already exists there. Choose "Existing folder on disk" to use it.` : "";
      },
   });
   if (!typed.some) {
      return;
   }
   const directory = vscode.Uri.joinPath(base, typed.value);
   try {
      await vscode.workspace.fs.createDirectory(directory);
   } catch (error) {
      void ctx.dialogs.warn(`Could not create ${typed.value}: ${error instanceof Error ? error.message : String(error)}`);
      return;
   }
   const full = joinFolderPath(place.parent, typed.value);
   if (isScannedAt(place, base)) {
      await ctx.tree.load();
      ctx.dialogs.status(`created folder ${full} in ${place.card.name}`);
      return;
   }
   await declareDirectory(ctx, place, full, directory);
}

async function existingDirectory(ctx: FeatureContext, place: Place): Promise<void> {
   const jsonFolder = path.dirname(place.card.jsonUri.fsPath);
   const startAt = vscode.Uri.file(jsonFolder);
   const picked = await ctx.dialogs.pickFolder(startAt, "Use as Folder");
   if (!picked.some) {
      return;
   }
   if (place.card.isFolder && pathKey(picked.value.fsPath) === pathKey(place.card.uri.fsPath)) {
      ctx.dialogs.info(`${place.card.name} is the module itself. Its files are items already.`);
      return;
   }
   const typed = await ctx.dialogs.input({
      prompt: `Name shown for ${picked.value.fsPath} in ${place.card.name}. Use / to nest`,
      value: path.basename(picked.value.fsPath),
      validateInput: (value) => validateFolderName(value, true) || takenMessage(place, value),
   });
   if (!typed.some) {
      return;
   }
   const full = joinFolderPath(place.parent, typed.value);
   await declareDirectory(ctx, place, full, picked.value);
}

async function declareDirectory(ctx: FeatureContext, place: Place, full: string, directory: vscode.Uri): Promise<void> {
   const jsonFolder = path.dirname(place.card.jsonUri.fsPath);
   const relative = toRelative(jsonFolder, directory.fsPath) || ".";
   let added = false;
   await ctx.library.edit(place.card.jsonUri, (doc) => {
      added = addFolderEntry(doc, place.card.key, { name: full, path: relative });
   });
   if (added) {
      ctx.dialogs.status(`added folder ${full} to ${place.card.name}`);
   }
}
