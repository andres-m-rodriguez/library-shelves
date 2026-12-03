import * as vscode from "vscode";
import type { Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import type { Option } from "../../option";
import { nodeLabel } from "../shared/nodes";
import { existsOnDisk, fileOf, isFileRow, isFolderRow, type FileRow } from "./targets";

export type OpenPlace = "here" | "side";

export async function openItems(ctx: FeatureContext, node: Option<Node>, place: OpenPlace): Promise<void> {
   const rows = ctx.selection.targetsOf(node).filter(isFileRow);
   if (!rows.length) {
      ctx.dialogs.info("Select a module or an item in the Library view to open it.");
      return;
   }
   let column = place === "side" ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;
   for (const row of rows) {
      const opened = await openRow(ctx, row, column);
      if (opened) {
         column = vscode.ViewColumn.Active;
      }
   }
}

async function openRow(ctx: FeatureContext, row: FileRow, column: vscode.ViewColumn): Promise<boolean> {
   const uri = fileOf(row);
   if (!uri.some) {
      return false;
   }
   if (!existsOnDisk(row)) {
      void ctx.dialogs.warn(`${nodeLabel(row)} is listed in the library, but it does not exist on disk.`);
      return false;
   }
   if (isFolderRow(row)) {
      await vscode.commands.executeCommand("revealInExplorer", uri.value);
      return false;
   }
   const options: vscode.TextDocumentShowOptions = { viewColumn: column, preview: false };
   await vscode.commands.executeCommand("vscode.open", uri.value, options);
   return true;
}
