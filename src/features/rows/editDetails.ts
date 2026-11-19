import { CATEGORIES_KEY, type Card, type Category, type Lesson, type LessonFolder, type Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { none, option, orElse, some, type Option } from "../../option";
import { parsers } from "../../parsers";
import { ALL_FIELDS, type Field } from "../../services";
import { folderIndex, listFolder } from "../folders/folderWrites";
import { listLesson } from "../shared/lessonEntries";

const CARD_FIELDS = ALL_FIELDS.filter((spec) => spec.field !== "tags");

const CATEGORY_FIELD_NAMES: Field[] = ["description", "date", "order", "color"];

const CATEGORY_FIELDS = ALL_FIELDS.filter((spec) => CATEGORY_FIELD_NAMES.includes(spec.field));

const FOLDER_FIELD_NAMES: Field[] = ["description", "order", "color"];

const FOLDER_FIELDS = ALL_FIELDS.filter((spec) => FOLDER_FIELD_NAMES.includes(spec.field));

const SELECT_FIRST = "Select a category, card, folder or lesson in the Library view first.";

export async function editDetails(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const target = ctx.selection.first(node);
   if (!target.some) {
      ctx.dialogs.info(SELECT_FIRST);
      return;
   }
   switch (target.value.kind) {
      case "category":
         return editCategory(ctx, target.value.category);
      case "card":
         return editCard(ctx, target.value.card);
      case "folder":
         return editFolder(ctx, target.value.folder);
      case "lesson":
         return editLesson(ctx, target.value.lesson);
      default:
         ctx.dialogs.info(SELECT_FIRST);
   }
}

function editCategory(ctx: FeatureContext, category: Category): Promise<void> {
   return ctx.fields.edit({
      label: category.name,
      jsonUri: category.jsonUri,
      fields: CATEGORY_FIELDS,
      locate: (data) => {
         const declaredKey = option(parsers.libraryFile.categoryKey(data, category.name));
         return some([CATEGORIES_KEY, orElse(declaredKey, category.name)]);
      },
   });
}

function editCard(ctx: FeatureContext, card: Card): Promise<void> {
   return ctx.fields.edit({
      label: card.name,
      jsonUri: card.jsonUri,
      fields: CARD_FIELDS,
      locate: (data) => (parsers.libraryFile.isCardMeta(data[card.key]) ? some([card.key]) : none),
   });
}

async function editFolder(ctx: FeatureContext, folder: LessonFolder): Promise<void> {
   const listed = await listFolder(ctx.library, folder);
   if (!listed) {
      return;
   }
   return ctx.fields.edit({
      label: folder.name,
      jsonUri: folder.card.jsonUri,
      fields: FOLDER_FIELDS,
      locate: (data) => {
         const index = folderIndex(data, folder.card.key, folder.path);
         return index < 0 ? none : some([folder.card.key, "folders", index]);
      },
   });
}

async function editLesson(ctx: FeatureContext, lesson: Lesson): Promise<void> {
   const listed = await listLesson(ctx.library, lesson);
   if (!listed) {
      return;
   }
   return ctx.fields.edit({
      label: lesson.meta.name,
      jsonUri: lesson.card.jsonUri,
      fields: ALL_FIELDS,
      locate: (data) => {
         const index = parsers.libraryFile.lessonIndex(data, lesson.card.key, lesson.meta.name);
         return index < 0 ? none : some([lesson.card.key, "lessons", index]);
      },
   });
}
