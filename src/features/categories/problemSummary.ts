import { CATEGORIES_KEY, type Card } from "../../contracts";
import { allFolders } from "../../library/cardContents";
import { none, some, type Option } from "../../option";

export interface ProblemCounts {
   undeclared: number;
   missing: number;
}

export function missingCount(cards: Card[]): number {
   let missing = 0;
   for (const card of cards) {
      if (card.categoryContents !== true && !card.exists) {
         missing += 1;
      }
      missing += card.lessons.filter((lesson) => !lesson.exists).length;
      missing += allFolders(card).filter((folder) => folder.physical && !folder.exists).length;
   }
   return missing;
}

export function problemSummary(counts: ProblemCounts): Option<string> {
   const parts: string[] = [];
   if (counts.undeclared) {
      const subject = counts.undeclared === 1 ? "category is" : "categories are";
      parts.push(`${counts.undeclared} ${subject} not declared in ${CATEGORIES_KEY}`);
   }
   if (counts.missing) {
      const subject = counts.missing === 1 ? "listed file or folder does" : "listed files or folders do";
      parts.push(`${counts.missing} ${subject} not exist on disk`);
   }
   if (!parts.length) {
      return none;
   }
   return some(`${parts.join(", and ")}.`);
}
