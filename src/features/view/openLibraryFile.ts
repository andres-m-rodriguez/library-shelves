import * as vscode from "vscode";
import type { FeatureContext } from "../../extension";

const TEXT_EDITOR = "default";

export async function openLibraryFile(ctx: FeatureContext): Promise<void> {
   const jsonUri = await ctx.library.find();
   if (!jsonUri.some) {
      return;
   }
   await vscode.commands.executeCommand("vscode.openWith", jsonUri.value, TEXT_EDITOR);
}
