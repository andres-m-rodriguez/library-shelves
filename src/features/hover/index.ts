import * as vscode from "vscode";
import type { Card, HoverAction, HoverRef, Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { none, option, some, type Option } from "../../option";
import { HOVER_ACTION_COMMAND } from "../../tree/hoverCards";

const COMMANDS: Record<Exclude<HoverAction, "open" | "openCard">, string> = {
   run: "library.runLesson",
   editDetails: "library.editDetails",
   addLesson: "library.addLesson",
   showGraph: "library.showLessonGraph",
   addCard: "library.addCard",
   newCardFile: "library.newCardFile",
   rename: "library.renameCategory",
   moveToCategory: "library.moveToCategory",
   setIcon: "library.setIcon",
   setColor: "library.setColor",
   configurePreview: "library.configurePreview",
};

export function register(ctx: FeatureContext): void {
   ctx.context.subscriptions.push(
      vscode.commands.registerCommand(HOVER_ACTION_COMMAND, (action: HoverAction, ref: HoverRef) => dispatch(ctx, action, ref)),
   );
}

async function dispatch(ctx: FeatureContext, action: HoverAction, ref: HoverRef): Promise<void> {
   const node = option(ctx.tree.resolveRef(ref));
   if (!node.some) {
      ctx.dialogs.info("That row is no longer in the library. Hover again after the view refreshes.");
      return;
   }
   switch (action) {
      case "open": {
         const target = targetOf(node.value);
         if (target.some) {
            await vscode.commands.executeCommand(target.value.command, target.value.uri);
         }
         return;
      }
      case "openCard": {
         const card = ctx.selection.cardOf(node);
         if (card.some) {
            const target = cardTarget(card.value);
            await vscode.commands.executeCommand(target.command, target.uri);
         }
         return;
      }
      default:
         await vscode.commands.executeCommand(COMMANDS[action], node.value);
   }
}

type OpenTarget = { command: "vscode.open" | "revealInExplorer"; uri: vscode.Uri };

function cardTarget(card: Card): OpenTarget {
   return card.isFolder ? { command: "revealInExplorer", uri: card.uri } : { command: "vscode.open", uri: card.uri };
}

function targetOf(node: Node): Option<OpenTarget> {
   switch (node.kind) {
      case "lesson":
         return some({ command: "vscode.open", uri: node.lesson.uri });
      case "card":
         return some(cardTarget(node.card));
      default:
         return none;
   }
}
