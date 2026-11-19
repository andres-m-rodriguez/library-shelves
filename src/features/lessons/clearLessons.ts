import type { Card, LessonMeta, Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { isCardMeta } from "../../library/jsonDocument";
import { option, orElse, type Option } from "../../option";
import { plural } from "../../services";

export async function clearLessons(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const cards = ctx.selection.targetsOfKind(node, "card").map((n) => n.card);
   if (!cards.length) {
      ctx.dialogs.info("Right-click a card in the Library view to clear its lessons.");
      return;
   }
   const subject = cards.length === 1 ? cards[0].name : "The selected cards";
   const total = cards.reduce((sum, c) => sum + listedCount(c), 0);
   const automatic = cards.reduce((sum, c) => sum + c.lessons.length - listedCount(c), 0);
   if (!total && automatic) {
      ctx.dialogs.info(`${subject} has no listed lessons to clear. Its ${plural(automatic, "lesson")} are files in a folder on disk; use Remove Lesson to hide one.`);
      return;
   }
   if (!total) {
      ctx.dialogs.info(`${subject} has no lessons to clear.`);
      return;
   }
   const stays = automatic ? ` ${plural(automatic, "lesson")} that are files in a folder on disk stay in the view, and files listed from such a folder come back as automatic lessons.` : "";
   const confirmed = await ctx.dialogs.confirm({
      question: `Clear ${plural(total, "listed lesson")} from ${plural(cards.length, "card")}?`,
      action: "Clear",
      affected: cards.map((c) => c.name),
      keeps: "The lesson files stay on disk.",
      changes: `Only the lessons list in the library is emptied; hidden markers are kept.${stays}`,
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
   ctx.dialogs.status(`cleared ${plural(total, "lesson")} from ${plural(cards.length, "card")}`);
}

function listedCount(card: Card): number {
   return card.lessons.filter((lesson) => lesson.listed).length;
}
