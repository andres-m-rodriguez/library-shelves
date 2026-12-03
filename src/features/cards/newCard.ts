import type * as vscode from "vscode";
import type { Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import type { Option } from "../../option";
import { addCard } from "./addCard";
import { newCardFile } from "./newCardFile";
import { newCardFolder } from "./newCardFolder";

type Item = vscode.QuickPickItem & ({ role: "createFile" } | { role: "createFolder" } | { role: "existing" });

const ITEMS: Item[] = [
   { role: "createFile", label: "$(new-file) Create file", description: "make a new file next to the library and list it as a module" },
   { role: "createFolder", label: "$(new-folder) Create folder", description: "make a new folder next to the library and list it as a module" },
   { role: "existing", label: "$(folder-opened) Add existing", description: "pick files or folders that are already there" },
];

export async function newCard(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const choice = await ctx.dialogs.pick(ITEMS, { placeHolder: "How to add the module" });
   if (!choice.some) {
      return;
   }
   switch (choice.value.role) {
      case "createFile":
         await newCardFile(ctx, node);
         return;
      case "createFolder":
         await newCardFolder(ctx, node);
         return;
      case "existing":
         await addCard(ctx, node);
         return;
   }
}
