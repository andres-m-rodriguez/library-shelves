import { CATEGORIES_KEY, type JsonPath, type Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { isCardMeta, type JsonDocument } from "../../library/jsonDocument";
import { ensureFolderEntry } from "../../library/writes";
import { none, option, orElse, some, type Option } from "../../option";
import { parsers } from "../../parsers";
import { setOption } from "../../services";
import { ensureListed } from "../shared/lessonEntries";
import { groupByJson, jsonUriOf, nodeColor, nodeLabel } from "../shared/nodes";

export async function setColor(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const targets = ctx.selection.targetsOf(node).filter((n) => n.kind !== "day");
   if (!targets.length) {
      ctx.dialogs.info("Right-click a category, card, folder or lesson in the Library view to color it.");
      return;
   }
   const single = targets.length === 1 ? some(targets[0]) : none;
   const choice = await ctx.colors.pick(single.some ? nodeLabel(single.value) : `${targets.length} rows`, single.some ? nodeColor(single.value) : none);
   if (!choice.some) {
      return;
   }
   const color = choice.value.kind === "color" ? some(choice.value.id) : none;
   const located = targets.map((n) => ({ node: n, jsonUri: jsonUriOf(n) }));
   for (const [jsonUri, group] of groupByJson(located)) {
      await ctx.library.edit(jsonUri, (doc) => {
         for (const { node: target } of group) {
            const colorPath = colorPathOf(doc, target);
            if (colorPath.some) {
               setOption(doc, colorPath.value, color);
            }
         }
      });
   }
}

function colorPathOf(doc: JsonDocument, node: Node): Option<JsonPath> {
   const data = doc.data();
   switch (node.kind) {
      case "category":
         return some([CATEGORIES_KEY, orElse(option(parsers.libraryFile.categoryKey(data, node.category.name)), node.category.name), "color"]);
      case "card":
         return isCardMeta(data[node.card.key]) ? some([node.card.key, "color"]) : none;
      case "folder": {
         const index = ensureFolderEntry(doc, node.folder.card.key, node.folder.path);
         return index < 0 ? none : some([node.folder.card.key, "folders", index, "color"]);
      }
      case "lesson": {
         const index = ensureListed(doc, node.lesson);
         return index < 0 ? none : some([node.lesson.card.key, "lessons", index, "color"]);
      }
      case "day":
         return none;
   }
}
