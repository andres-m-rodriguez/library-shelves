import * as path from "path";
import * as vscode from "vscode";
import type { CardMeta, Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { exists, toRelative } from "../../library/files";
import { map, option, some, type Option } from "../../option";
import { parsers } from "../../parsers";
import { nextCardOrder } from "../shared/nodes";

export async function newCardFolder(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const category = ctx.selection.categoryClicked(node);
   const jsonUri = category.some ? some(category.value.jsonUri) : await ctx.library.find();
   if (!jsonUri.some) {
      return;
   }
   const folder = path.dirname(jsonUri.value.fsPath);
   const typed = await ctx.dialogs.input({
      prompt: category.some ? `Name of the folder for the new module in ${category.value.name}` : "Name of the folder for the new module",
      placeHolder: "week-3",
      validateInput: async (value) => {
         const invalid = option(parsers.fileName.validate(value));
         if (invalid.some) {
            return invalid.value;
         }
         const folderName = value.trim();
         const candidate = vscode.Uri.file(path.join(folder, folderName));
         const alreadyThere = await exists(candidate);
         return alreadyThere ? `${folderName} already exists. Use Add Existing Files as Modules to list it instead.` : "";
      },
   });
   if (!typed.some) {
      return;
   }
   const folderName = typed.value.trim();
   const folderPath = path.join(folder, folderName);
   const folderUri = vscode.Uri.file(folderPath);
   try {
      await vscode.workspace.fs.createDirectory(folderUri);
   } catch (error) {
      void ctx.dialogs.warn(`Could not create ${folderName}: ${error instanceof Error ? error.message : String(error)}`);
      return;
   }
   const categoryName = map(category, (c) => c.name);
   const nothingMoving = new Set<string>();
   const key = toRelative(folder, folderUri.fsPath);
   await ctx.library.edit(jsonUri.value, (doc, data) => {
      const meta: CardMeta = categoryName.some ? { category: categoryName.value, order: nextCardOrder(data, categoryName, nothingMoving) } : {};
      doc.set([key], meta);
   });
   await vscode.commands.executeCommand("revealInExplorer", folderUri);
}
