import type { Card, LessonMeta, Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { isCardMeta } from "../../library/jsonDocument";
import { option, orElse, type Option } from "../../option";
import { plural } from "../../services";

export async function clearLessons(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const cards = ctx.selection.targetsOfKind(node, "card").map((n) => n.card);
   if (!cards.length) {
      ctx.dialogs.info("Right-click a module in the Library view to remove all its items.");
      return;
   }
   const subject = cards.length === 1 ? cards[0].name : "The selected modules";
   const total = cards.reduce((sum, c) => sum + listedCount(c), 0);
   const automatic = cards.reduce((sum, c) => sum + c.lessons.length - listedCount(c), 0);
   if (!total && automatic) {
      ctx.dialogs.info(`${subject} has no listed items to remove. Its ${plural(automatic, "item")} are files in a folder on disk; use Remove from Library to hide one.`);
      return;
   }
   if (!total) {
      ctx.dialogs.info(`${subject} has no items to remove.`);
      return;
   }
   const stays = automatic ? ` ${plural(automatic, "item")} that are files in a folder on disk stay in the view, and files listed from such a folder come back as automatic items.` : "";
   const confirmed = await ctx.dialogs.confirm({
      question: `Remove ${plural(total, "listed item")} from ${plural(cards.length, "module")}?`,
      action: "Remove",
      affected: cards.map((c) => c.name),
      keeps: "The item files stay on disk.",
      changes: `Only the items list in the library is emptied; hidden markers are kept.${stays}`,
   });
   if (!confirmed) {
      return;
   }

   const batch = ctx.library.batch();
   for (const card of cards) {
      const opened = await batch.open(card.jsonUri);
      if (!opened.some) {
         continue;
      }
      const entry = opened.value.doc.data()[card.key];
      if (isCardMeta(entry)) {
         const lessons = orElse(option(entry.lessons), []);
         const hidden: LessonMeta[] = lessons.filter((lesson) => lesson.hidden === true);
         opened.value.doc.set([card.key, "lessons"], hidden);
      }
   }
   await batch.saveAll();
   ctx.dialogs.status(`removed ${plural(total, "item")} from ${plural(cards.length, "module")}`);
}

function listedCount(card: Card): number {
   return card.lessons.filter((lesson) => lesson.listed).length;
}
