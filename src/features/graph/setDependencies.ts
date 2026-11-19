import * as path from "path";
import type * as vscode from "vscode";
import type { Lesson, Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { findCycle } from "../../library/lessonGraph";
import { map, none, option, orElse, some, type Option } from "../../option";
import { plural, setOption } from "../../services";
import { ensureListed } from "../shared/lessonEntries";

type DependencyItem = vscode.QuickPickItem & { name: string };

export function dependenciesOf(lesson: Lesson): string[] {
   return orElse(option(lesson.meta.dependsOn), []);
}

export function cycleWith(lessons: Lesson[], lesson: Lesson, chosen: string[]): Option<string[]> {
   const dependencies = new Map<string, string[]>();
   for (const other of lessons) {
      dependencies.set(other.meta.name, dependenciesOf(other));
   }
   dependencies.set(lesson.meta.name, chosen);
   return option(findCycle(dependencies, lesson.meta.name));
}

export async function setDependencies(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const targets = ctx.selection.targetsOfKind(node, "lesson");
   const target = map(option(targets[0]), (n) => n.lesson);
   if (!target.some) {
      ctx.dialogs.info("Right-click a lesson in the Library view to choose the lessons it depends on.");
      return;
   }
   const lesson = target.value;
   const { card } = lesson;
   const label = path.basename(lesson.meta.name);
   const current = new Set(dependenciesOf(lesson));
   const others = card.lessons.filter((other) => other !== lesson);
   const known = new Set(others.map((other) => other.meta.name));
   const missing = [...current].filter((name) => !known.has(name));
   if (!others.length && !missing.length) {
      ctx.dialogs.info(`${label} is the only lesson in ${card.name}. Add more lessons to connect them.`);
      return;
   }
   const lessonItems: DependencyItem[] = others.map((other) => ({
      name: other.meta.name,
      label: path.basename(other.meta.name),
      description: describe(other),
      picked: current.has(other.meta.name),
   }));
   const missingItems: DependencyItem[] = missing.map((name) => ({
      name,
      label: path.basename(name),
      description: "missing: not a lesson of this card. Uncheck to drop it",
      picked: true,
   }));
   const picks = await ctx.dialogs.pickMany([...lessonItems, ...missingItems], {
      placeHolder: `Lessons that ${label} depends on. They come before it in the graph`,
      matchOnDescription: true,
   });
   if (!picks.some) {
      return;
   }
   const chosen = picks.value.map((item) => item.name);
   const cycle = cycleWith(card.lessons, lesson, chosen);
   if (cycle.some) {
      const trail = cycle.value.map((name) => path.basename(name)).join(" > ");
      void ctx.dialogs.warn(`Not saved, because that would make the lessons depend on each other in a circle: ${trail}. Uncheck one of them.`);
      return;
   }
   let saved = false;
   await ctx.library.edit(card.jsonUri, (doc) => {
      const index = ensureListed(doc, lesson);
      if (index < 0) {
         return;
      }
      const value: Option<string[]> = chosen.length ? some(chosen) : none;
      setOption(doc, [card.key, "lessons", index, "dependsOn"], value);
      saved = true;
   });
   if (saved) {
      ctx.dialogs.status(`${label} depends on ${plural(chosen.length, "lesson")}`);
   }
}

function describe(lesson: Lesson): string {
   const title = orElse(option(lesson.meta.title), "");
   const parts = [title, lesson.folderPath].filter((part) => part !== "");
   return parts.join(" · ");
}
