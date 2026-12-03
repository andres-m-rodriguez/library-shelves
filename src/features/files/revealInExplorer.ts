import * as vscode from "vscode";
import type { Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { compact, option, type Option } from "../../option";
import { fileOf } from "./targets";

export async function revealInExplorer(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const targets = ctx.selection.targetsOf(node);
   const files = targets.map(fileOf);
   const uris = compact(files);
   const first = option(uris[0]);
   if (!first.some) {
      ctx.dialogs.info("Select a module, an item or a folder on disk in the Library view to reveal it in the Explorer.");
      return;
   }
   await vscode.commands.executeCommand("revealInExplorer", first.value);
}
