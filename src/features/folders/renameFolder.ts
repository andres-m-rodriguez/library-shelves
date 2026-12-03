import type { LessonFolder, Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { findFolder } from "../../library/cardContents";
import { map, option, type Option } from "../../option";
import { joinFolderPath, parentPathOf, renameFolderEntries, validateFolderName } from "./folderWrites";

export function folderOf(ctx: FeatureContext, node: Option<Node>): Option<LessonFolder> {
   const targets = ctx.selection.targetsOfKind(node, "folder");
   return map(option(targets[0]), (n) => n.folder);
}

export function isDeclaredDirectory(folder: LessonFolder): boolean {
   return folder.physical && option(folder.meta.path).some;
}

export async function renameFolder(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const folder = folderOf(ctx, node);
   if (!folder.some) {
      ctx.dialogs.info("Right-click a folder inside a module in the Library view to rename it.");
      return;
   }
   const { card, path: oldPath, name, physical } = folder.value;
   if (physical && !isDeclaredDirectory(folder.value)) {
      ctx.dialogs.info(`${name} is a directory on disk, and its name is the directory name. Rename it in the Explorer.`);
      return;
   }
   const parent = parentPathOf(oldPath);
   const note = physical ? " Only the name shown in the Library view changes, the directory keeps its name." : "";
   const typed = await ctx.dialogs.input({
      prompt: `New name for the folder ${name}.${note}`,
      value: name,
      validateInput: (value) => {
         const invalid = validateFolderName(value, false);
         if (invalid) {
            return invalid;
         }
         const candidate = joinFolderPath(parent, value);
         const taken = option(findFolder(card, candidate));
         return taken.some && taken.value !== folder.value ? `${candidate} already exists in ${card.name}` : "";
      },
   });
   if (!typed.some) {
      return;
   }
   const newPath = joinFolderPath(parent, typed.value);
   if (newPath === oldPath) {
      return;
   }
   await ctx.library.edit(card.jsonUri, (doc) => {
      renameFolderEntries(doc, card.key, oldPath, newPath);
   });
   ctx.dialogs.status(`renamed folder ${name} to ${typed.value}`);
}
