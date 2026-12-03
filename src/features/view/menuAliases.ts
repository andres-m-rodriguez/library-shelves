import * as vscode from "vscode";

export const MENU_ALIASES: Record<string, string> = {
   "library.menu.newCardFile": "library.newCardFile",
   "library.menu.newCardFolder": "library.newCardFolder",
   "library.menu.newLessonFile": "library.newLessonFile",
   "library.menu.newFolder": "library.newFolder",
   "library.menu.newCategory": "library.newCategory",
   "library.menu.newLibrary": "library.newLibrary",
};

export function registerMenuAliases(): vscode.Disposable[] {
   const entries = Object.entries(MENU_ALIASES);
   return entries.map(([alias, target]) => {
      const run = (...args: unknown[]) => vscode.commands.executeCommand(target, ...args);
      return vscode.commands.registerCommand(alias, run);
   });
}
