import { CATEGORIES_KEY, type JsonPath, type Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import type { JsonDocument } from "../../library/jsonDocument";
import { map, none, option, some, type Option } from "../../option";
import { parsers } from "../../parsers";
import { plural, type Data } from "../../services";
import { folderIndex } from "../folders/folderWrites";
import { groupByJson, jsonUriOf, nodeLabel } from "../shared/nodes";

export const APPEARANCE_KEYS = ["icon", "color", "row", "preview"];

export async function resetAppearance(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const targets = ctx.selection.targetsOf(node).filter((n) => n.kind !== "day");
   if (!targets.length) {
      ctx.dialogs.info("Right-click a category, module, folder or item in the Library view to reset its appearance.");
      return;
   }
   const located = targets.map((n) => ({ node: n, jsonUri: jsonUriOf(n) }));
   let cleared = 0;
   for (const [jsonUri, group] of groupByJson(located)) {
      await ctx.library.edit(jsonUri, (doc) => {
         for (const { node: target } of group) {
            cleared += resetAppearanceIn(doc, target);
         }
      });
   }
   const subject = targets.length === 1 ? nodeLabel(targets[0]) : plural(targets.length, "row");
   if (!cleared) {
      ctx.dialogs.info(`${subject}: no icon, color, row layout or hover preview of its own to reset. What it shows is inherited.`);
      return;
   }
   ctx.dialogs.status(`reset the appearance of ${subject}`);
}

export function resetAppearanceIn(doc: JsonDocument, node: Node): number {
   const data = doc.data();
   const entryPath = appearancePathOf(data, node);
   if (!entryPath.some) {
      return 0;
   }
   const entry = valueAt(data, entryPath.value);
   if (!entry.some) {
      return 0;
   }
   const present = APPEARANCE_KEYS.filter((key) => key in entry.value);
   for (const key of present) {
      doc.remove([...entryPath.value, key]);
   }
   return present.length;
}

export function appearancePathOf(data: Data, node: Node): Option<JsonPath> {
   switch (node.kind) {
      case "category": {
         const key = option(parsers.libraryFile.categoryKey(data, node.category.name));
         return map(key, (declared): JsonPath => [CATEGORIES_KEY, declared]);
      }
      case "card":
         return parsers.libraryFile.isCardMeta(data[node.card.key]) ? some([node.card.key]) : none;
      case "folder": {
         const index = folderIndex(data, node.folder.card.key, node.folder.path);
         return index < 0 ? none : some([node.folder.card.key, "folders", index]);
      }
      case "lesson": {
         const index = parsers.libraryFile.lessonIndex(data, node.lesson.card.key, node.lesson.meta.name);
         return index < 0 ? none : some([node.lesson.card.key, "lessons", index]);
      }
      case "day":
         return none;
   }
}

function valueAt(data: Data, jsonPath: JsonPath): Option<Data> {
   let current: Option<unknown> = some(data);
   for (const segment of jsonPath) {
      if (!current.some || typeof current.value !== "object") {
         return none;
      }
      const holder = current.value as Record<string | number, unknown>;
      current = option(holder[segment]);
   }
   return current.some && typeof current.value === "object" ? some(current.value as Data) : none;
}
