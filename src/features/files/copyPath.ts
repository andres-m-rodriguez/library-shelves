import * as vscode from "vscode";
import type { Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import type { Option } from "../../option";
import { plural } from "../../services";
import { filePathsOf } from "./targets";

export async function copyPath(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const targets = ctx.selection.targetsOf(node);
   const paths = filePathsOf(targets);
   if (!paths.length) {
      ctx.dialogs.info("Select a module, an item or a folder on disk in the Library view to copy its path.");
      return;
   }
   const text = paths.join("\n");
   await vscode.env.clipboard.writeText(text);
   ctx.dialogs.status(`copied ${plural(paths.length, "path")}`);
}
