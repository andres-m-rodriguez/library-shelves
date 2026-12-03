import * as path from "path";
import * as vscode from "vscode";
import { type CardMeta, isLibraryFile, NEW_CARD_NAME_MAX, type NewCardKind, type ShelfReply } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { exists, toRelative } from "../../library/files";
import { isCardMeta, type JsonDocument } from "../../library/jsonDocument";
import { resolveShelfRef } from "../../library/shelf";
import { option, type Option } from "../../option";
import { parsers } from "../../parsers";
import { headerFor } from "../shared/fileHeaders";
import { nextCardOrder } from "../shared/nodes";
import { moveTo } from "./detailsEdits";

export type NameCheck = { ok: true; name: string } | { ok: false; reason: string };

const DEFAULT_MODULE_EXTENSION = ".md";
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const ONLY_DOTS = /^\.+$/;
const DEVICE_NAMES = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

export function checkModuleName(typed: string, kind: NewCardKind): NameCheck {
   const trimmed = typed.trim();
   if (CONTROL_CHARS.test(trimmed)) {
      return refuse("The name cannot contain line breaks or other control characters.");
   }
   const invalid = option(parsers.fileName.validate(trimmed));
   if (invalid.some) {
      return refuse(invalid.value);
   }
   if (ONLY_DOTS.test(trimmed)) {
      return refuse("The name cannot be only dots.");
   }
   if (trimmed.endsWith(".")) {
      return refuse("The name cannot end with a dot.");
   }
   if (trimmed.startsWith("$")) {
      return refuse("The name cannot start with $. The library keeps those names for its own settings.");
   }
   if (trimmed === "__proto__") {
      return refuse("That name cannot be a key in the library file. Pick another one.");
   }
   if (DEVICE_NAMES.test(trimmed)) {
      return refuse("Windows keeps that name for a device. Pick another one.");
   }
   const name = kind === "file" ? parsers.fileName.withDefaultExtension(trimmed, DEFAULT_MODULE_EXTENSION) : trimmed;
   if (name.length > NEW_CARD_NAME_MAX) {
      return refuse(`The name is too long. Keep it under ${NEW_CARD_NAME_MAX} characters.`);
   }
   if (isLibraryFile(name)) {
      return refuse("That name is a library file. Pick another one.");
   }
   return { ok: true, name };
}

export function isListed(doc: JsonDocument, key: string): boolean {
   const wanted = key.toLowerCase();
   const keys = Object.keys(doc.data());
   return keys.some((known) => known.toLowerCase() === wanted);
}

export function listModule(doc: JsonDocument, key: string, category: Option<string>): boolean {
   if (isListed(doc, key)) {
      return false;
   }
   const nothingMoving = new Set<string>();
   const order = nextCardOrder(doc.data(), category, nothingMoving);
   const meta: CardMeta = category.some ? { category: category.value, order } : { order };
   doc.set([key], meta);
   return isCardMeta(doc.data()[key]);
}

export async function createModule(ctx: FeatureContext, uri: vscode.Uri, categoryName: string, typed: string, kind: NewCardKind): Promise<ShelfReply> {
   const failed = (reason: string): ShelfReply => ({ type: "createFailed", category: categoryName, reason });
   const checked = checkModuleName(typed, kind);
   if (!checked.ok) {
      return failed(checked.reason);
   }
   const move = moveTo(ctx, uri, categoryName);
   if (move.kind !== "move") {
      return failed("That category is no longer in the library.");
   }
   const name = checked.name;
   const folder = path.dirname(uri.fsPath);
   const target = path.resolve(folder, name);
   if (path.dirname(target) !== path.resolve(folder)) {
      return failed("The name has to stay next to the library file.");
   }
   const targetUri = vscode.Uri.file(target);
   const key = toRelative(folder, target);
   const opened = await ctx.library.open(uri);
   if (!opened.some) {
      return failed("The library file could not be read.");
   }
   if (isListed(opened.value.doc, key)) {
      return failed(`${name} is already a module in this library.`);
   }
   const alreadyThere = await exists(targetUri);
   if (alreadyThere) {
      return failed(`${name} already exists. Choose Existing to list it instead.`);
   }
   try {
      if (kind === "folder") {
         await vscode.workspace.fs.createDirectory(targetUri);
      } else {
         const content = Buffer.from(initialContent(name), "utf8");
         await vscode.workspace.fs.writeFile(targetUri, content);
      }
   } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return failed(`Could not create ${name}: ${detail}`);
   }
   let listed = false;
   const saved = await ctx.library.edit(uri, (doc) => {
      listed = listModule(doc, key, move.category);
   });
   if (!saved || !listed) {
      return failed(`${name} was created, but the library could not list it. Choose Existing to add it.`);
   }
   return { type: "created", category: categoryName, key };
}

export async function addExistingModules(ctx: FeatureContext, uri: vscode.Uri, categoryName: string): Promise<void> {
   if (!categoryName.trim()) {
      await vscode.commands.executeCommand("library.addCard");
      return;
   }
   const { tree } = ctx;
   const ref = { kind: "category" as const, name: categoryName };
   const node = option(resolveShelfRef(uri.fsPath, tree.categories, tree.uncategorized, ref));
   if (!node.some) {
      ctx.dialogs.info("That category is no longer in the library.");
      return;
   }
   await vscode.commands.executeCommand("library.addCard", node.value);
}

function refuse(reason: string): NameCheck {
   return { ok: false, reason };
}

function initialContent(fileName: string): string {
   if (parsers.fileName.isMarkdown(fileName)) {
      const title = path.basename(fileName, path.extname(fileName));
      return `# ${title}\n`;
   }
   return headerFor(fileName, "module");
}
