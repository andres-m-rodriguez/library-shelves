import * as vscode from "vscode";
import type { FeatureContext } from "../../extension";
import { VIEW_MODES } from "../../tree/viewModes";
import { collapseAll } from "./collapseAll";
import { registerMenuAliases } from "./menuAliases";
import { openLibraryFile } from "./openLibraryFile";

export function register(ctx: FeatureContext): void {
   ctx.context.subscriptions.push(
      vscode.commands.registerCommand("library.sortBy", () => sortBy(ctx)),
      vscode.commands.registerCommand("library.refresh", () => ctx.reload()),
      vscode.commands.registerCommand("library.collapseAll", () => collapseAll()),
      vscode.commands.registerCommand("library.openLibraryFile", () => openLibraryFile(ctx)),
      ...registerMenuAliases(),
   );
}

async function sortBy(ctx: FeatureContext): Promise<void> {
   const pick = await ctx.dialogs.pick(
      VIEW_MODES.map((m) => ({
         label: `$(${m.icon}) ${m.label}`,
         detail: m.detail,
         description: m.mode === ctx.tree.mode ? "current" : "",
         mode: m.mode,
      })),
      { placeHolder: "Arrange the library by", matchOnDetail: true },
   );
   if (pick.some) {
      ctx.setMode(pick.value.mode);
   }
}
