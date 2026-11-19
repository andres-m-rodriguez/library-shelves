import type { Lesson } from "../../contracts";
import type { JsonDocument } from "../../library/jsonDocument";
import { ensureLessonEntry } from "../../library/writes";
import { parsers } from "../../parsers";
import type { Library } from "../../services/library";

export function ensureListed(doc: JsonDocument, lesson: Lesson): number {
   if (lesson.listed) {
      const data = doc.data();
      return parsers.libraryFile.lessonIndex(data, lesson.card.key, lesson.meta.name);
   }
   return ensureLessonEntry(doc, lesson.card.key, lesson.meta.name);
}

export async function listLesson(library: Library, lesson: Lesson): Promise<boolean> {
   if (lesson.listed) {
      return true;
   }
   let index = -1;
   const saved = await library.edit(lesson.card.jsonUri, (doc) => {
      index = ensureLessonEntry(doc, lesson.card.key, lesson.meta.name);
   });
   return saved && index >= 0;
}
