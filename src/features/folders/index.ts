import * as vscode from "vscode";
import type { Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { option } from "../../option";
import { moveLessonToFolder } from "./moveLessonToFolder";
import { newFolder } from "./newFolder";
import { removeFolder } from "./removeFolder";
import { renameFolder } from "./renameFolder";

export { removeFolder } from "./removeFolder";
export { renameFolder } from "./renameFolder";

export function register(ctx: FeatureContext): void {
   ctx.context.subscriptions.push(
      vscode.commands.registerCommand("library.newFolder", (node?: Node) => newFolder(ctx, option(node))),
      vscode.commands.registerCommand("library.renameFolder", (node?: Node) => renameFolder(ctx, option(node))),
      vscode.commands.registerCommand("library.removeFolder", (node?: Node) => removeFolder(ctx, option(node))),
      vscode.commands.registerCommand("library.moveLessonToFolder", (node?: Node) => moveLessonToFolder(ctx, option(node))),
   );
}
