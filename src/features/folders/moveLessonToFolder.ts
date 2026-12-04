import type * as vscode from "vscode";
import type { Card, Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { allFolders, normalizeFolderPath, rootFolderValue } from "../../library/cardContents";
import { none, some, type Option } from "../../option";
import { plural } from "../../services";
import { setLessonFolder, validateFolderName } from "./folderWrites";

type TargetItem = vscode.QuickPickItem & ({ role: "root" } | { role: "folder"; path: string } | { role: "create" });

export async function moveLessonToFolder(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const lessons = ctx.selection.targetsOfKind(node, "lesson").map((n) => n.lesson);
   if (!lessons.length) {
      ctx.dialogs.info("Select one or more items in the Library view to move them to a folder.");
      return;
   }
   const card = lessons[0].card;
   if (lessons.some((lesson) => lesson.card !== card)) {
      ctx.dialogs.info("Select items of one module at a time. Folders belong to a module.");
      return;
   }
   const destination = await pickDestination(ctx, card);
   if (!destination.some) {
      return;
   }
   let moved = 0;
   await ctx.library.edit(card.jsonUri, (doc) => {
      for (const lesson of lessons) {
         const folder = destination.value || rootFolderValue(card, lesson.uri);
         moved += setLessonFolder(doc, card.key, [lesson.meta.name], folder);
      }
   });
   const where = destination.value || card.name;
   ctx.dialogs.status(`moved ${plural(moved, "item")} to ${where}`);
}

async function pickDestination(ctx: FeatureContext, card: Card): Promise<Option<string>> {
   const virtual = allFolders(card).filter((folder) => !folder.physical);
   const folderItems: TargetItem[] = virtual.map((folder) => ({ role: "folder", path: folder.path, label: `$(folder) ${folder.path}` }));
   const items: TargetItem[] = [
      { role: "root", label: `$(book) ${card.name}`, description: "no folder" },
      ...folderItems,
      { role: "create", label: "$(new-folder) New virtual folder..." },
   ];
   const pick = await ctx.dialogs.pick(items, {
      placeHolder: "Move to which folder? Folders on disk are not listed: move the file in the Explorer for those",
      matchOnDescription: true,
   });
   if (!pick.some) {
      return none;
   }
   switch (pick.value.role) {
      case "root":
         return some("");
      case "folder":
         return some(pick.value.path);
      case "create": {
         const typed = await ctx.dialogs.input({
            prompt: `Name of the new virtual folder in ${card.name}. Use / to nest, for example Exercises/Basics`,
            placeHolder: "Exercises",
            validateInput: (value) => validateFolderName(value, true),
         });
         return typed.some ? some(normalizeFolderPath(typed.value)) : none;
      }
   }
}
