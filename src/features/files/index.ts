import * as vscode from "vscode";
import type { Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { option } from "../../option";
import { copyPath } from "./copyPath";
import { openItems } from "./openItem";
import { revealInExplorer } from "./revealInExplorer";

export function register(ctx: FeatureContext): void {
   ctx.context.subscriptions.push(
      vscode.commands.registerCommand("library.openItem", (node?: Node) => openItems(ctx, option(node), "here")),
      vscode.commands.registerCommand("library.openToSide", (node?: Node) => openItems(ctx, option(node), "side")),
      vscode.commands.registerCommand("library.revealInExplorer", (node?: Node) => revealInExplorer(ctx, option(node))),
      vscode.commands.registerCommand("library.copyPath", (node?: Node) => copyPath(ctx, option(node))),
   );
}
