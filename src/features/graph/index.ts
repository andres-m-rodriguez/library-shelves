import * as vscode from "vscode";
import type { Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { option, type Option } from "../../option";
import { setDependencies as setCardDependencies } from "../cards/setDependencies";
import { setDependencies } from "./setDependencies";
import { showLessonGraph, watchGraph } from "./showLessonGraph";

export function register(ctx: FeatureContext): void {
   ctx.context.subscriptions.push(
      vscode.commands.registerCommand("library.setDependencies", (node?: Node) => chooseDependencies(ctx, option(node))),
      vscode.commands.registerCommand("library.showLessonGraph", (node?: Node) => showLessonGraph(ctx, option(node))),
      watchGraph(ctx),
   );
}

function chooseDependencies(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const lessons = ctx.selection.targetsOfKind(node, "lesson");
   return lessons.length ? setDependencies(ctx, node) : setCardDependencies(ctx, node);
}