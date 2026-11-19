import * as path from "path";
import type * as vscode from "vscode";
import type { Card, Lesson } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { none, option, some, type Option } from "../../option";
import { setOption } from "../../services";
import { cycleWith, dependenciesOf } from "../graph/setDependencies";
import { ensureListed } from "../shared/lessonEntries";

interface LessonPair {
   card: Card;
   lesson: Lesson;
   prerequisite: string;
}

export async function linkLessons(ctx: FeatureContext, uri: vscode.Uri, cardKey: string, prerequisite: string, lessonName: string): Promise<void> {
   const pair = findPair(ctx, uri, cardKey, lessonName, prerequisite);
   if (!pair.some) {
      ctx.dialogs.info("That lesson is no longer in the card.");
      return;
   }
   const { card, lesson } = pair.value;
   if (prerequisite === lessonName) {
      ctx.dialogs.info("A lesson cannot depend on itself.");
      return;
   }
   const isLesson = card.lessons.some((other) => other.meta.name === prerequisite);
   if (!isLesson) {
      ctx.dialogs.info("That lesson is no longer in the card.");
      return;
   }
   const current = dependenciesOf(lesson);
   if (current.includes(prerequisite)) {
      return;
   }
   const chosen = [...current, prerequisite];
   const cycle = cycleWith(card.lessons, lesson, chosen);
   if (cycle.some) {
      const names = cycle.value.map((name) => path.basename(name));
      const trail = names.join(" > ");
      ctx.dialogs.info(`Not linked, because that would make the lessons depend on each other in a circle: ${trail}.`);
      return;
   }
   await writeDependencies(ctx, card, lesson, chosen);
}

export async function unlinkLessons(ctx: FeatureContext, uri: vscode.Uri, cardKey: string, prerequisite: string, lessonName: string): Promise<void> {
   const pair = findPair(ctx, uri, cardKey, lessonName, prerequisite);
   if (!pair.some) {
      return;
   }
   const { card, lesson } = pair.value;
   const current = dependenciesOf(lesson);
   if (!current.includes(prerequisite)) {
      return;
   }
   const kept = current.filter((name) => name !== prerequisite);
   await writeDependencies(ctx, card, lesson, kept);
}

function findPair(ctx: FeatureContext, uri: vscode.Uri, cardKey: string, lessonName: string, prerequisite: string): Option<LessonPair> {
   const wanted = uri.fsPath.toLowerCase();
   const card = option(ctx.tree.cards.find((candidate) => candidate.jsonUri.fsPath.toLowerCase() === wanted && candidate.key === cardKey));
   if (!card.some) {
      return none;
   }
   const lesson = option(card.value.lessons.find((candidate) => candidate.meta.name === lessonName));
   if (!lesson.some) {
      return none;
   }
   const pair: LessonPair = { card: card.value, lesson: lesson.value, prerequisite };
   return some(pair);
}

async function writeDependencies(ctx: FeatureContext, card: Card, lesson: Lesson, chosen: string[]): Promise<void> {
   await ctx.library.edit(card.jsonUri, (doc) => {
      const index = ensureListed(doc, lesson);
      if (index < 0) {
         return;
      }
      const value: Option<string[]> = chosen.length ? some(chosen) : none;
      setOption(doc, [card.key, "lessons", index, "dependsOn"], value);
   });
}
