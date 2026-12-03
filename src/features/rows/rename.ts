import type { Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import type { Option } from "../../option";
import { renameCategory } from "../categories";
import { renameFolder } from "../folders";
import { editDetails } from "./editDetails";

const SELECT_FIRST = "Select a category or a folder in the Library view to rename it. For a module or an item, F2 opens Edit Details, where its title is.";

export async function rename(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const target = ctx.selection.first(node);
   if (!target.some) {
      ctx.dialogs.info(SELECT_FIRST);
      return;
   }
   switch (target.value.kind) {
      case "category":
         return renameCategory(ctx, target);
      case "folder":
         return renameFolder(ctx, target);
      case "card":
      case "lesson":
         return editDetails(ctx, target);
      case "day":
         ctx.dialogs.info(SELECT_FIRST);
   }
}
