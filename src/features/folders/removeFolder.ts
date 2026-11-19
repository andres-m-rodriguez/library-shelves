import type { Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { lessonCount } from "../../library/cardContents";
import type { Option } from "../../option";
import { plural } from "../../services";
import { removeFolderEntries } from "./folderWrites";
import { folderOf, isDeclaredDirectory } from "./renameFolder";

export async function removeFolder(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const folder = folderOf(ctx, node);
   if (!folder.some) {
      ctx.dialogs.info("Right-click a folder inside a card in the Library view to remove it.");
      return;
   }
   const { card, path: folderPath, name, physical } = folder.value;
   if (physical && !isDeclaredDirectory(folder.value)) {
      ctx.dialogs.info(`${name} is a directory inside a folder the library already shows, so it stays in the view while it exists on disk. Nothing was changed.`);
      return;
   }
   const count = lessonCount(folder.value);
   const virtualChanges = count
      ? `Its ${plural(count, "lesson")} stay in ${card.name} and move to the card itself.`
      : "It has no lessons.";
   const physicalChanges = "The files in it are no longer shown as lessons, except the ones listed in the library.";
   const confirmed = await ctx.dialogs.confirm({
      question: `Remove the folder "${name}" from ${card.name}?`,
      action: "Remove",
      affected: [],
      keeps: "No file or directory is deleted from disk.",
      changes: `Only the library file changes. ${physical ? physicalChanges : virtualChanges}`,
   });
   if (!confirmed) {
      return;
   }
   await ctx.library.edit(card.jsonUri, (doc) => {
      removeFolderEntries(doc, card.key, folderPath);
   });
   ctx.dialogs.status(`removed folder ${name} from ${card.name}`);
}
