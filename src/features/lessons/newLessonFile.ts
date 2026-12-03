import * as path from "path";
import * as vscode from "vscode";
import { isLibraryFile, LIBRARY_FILE, type Card, type LessonMeta, type Node } from "../../contracts";
import type { FeatureContext } from "../../extension";
import { exists, toRelative } from "../../library/files";
import { DEFAULT_LESSON_EXTENSION } from "../../library/running";
import { none, option, some, type Option } from "../../option";
import { parsers } from "../../parsers";
import { headerFor } from "../shared/fileHeaders";
import { appendLessons } from "./lessonWrites";

export async function newLessonFile(ctx: FeatureContext, node: Option<Node>): Promise<void> {
   const card = ctx.selection.cardOf(node);
   if (!card.some) {
      ctx.dialogs.info("Select a module, or something inside one, in the Library view first.");
      return;
   }
   const jsonFolder = path.dirname(card.value.jsonUri.fsPath);
   const place = placeOf(ctx.selection.first(node), card.value, jsonFolder);
   const prompt = place.inside.some
      ? `New item file in ${place.inside.value}/. No extension means .cs`
      : `New item file for ${card.value.name}. No extension means .cs`;
   const typed = await ctx.dialogs.input({
      prompt,
      placeHolder: "declare.cs",
      validateInput: (value) => {
         const invalid = option(parsers.fileName.validate(value));
         if (invalid.some) {
            return invalid.value;
         }
         return isLibraryFile(value.trim()) ? `${value.trim()} is a library file` : "";
      },
   });
   if (!typed.some) {
      return;
   }
   const fileName = parsers.fileName.withDefaultExtension(typed.value, DEFAULT_LESSON_EXTENSION);
   const folder = jsonFolder;
   const filePath = path.join(place.directory, fileName);
   const uri = vscode.Uri.file(filePath);

   const alreadyThere = await exists(uri);
   if (alreadyThere) {
      const addExisting = "Add existing file";
      const where = place.inside.some ? `in ${place.inside.value}/` : `next to ${LIBRARY_FILE}`;
      const choice = await ctx.dialogs.ask(`${fileName} already exists ${where}. Add it to ${card.value.name} as it is?`, addExisting);
      if (!choice.some) {
         return;
      }
   } else {
      const headerText = headerFor(fileName, `part of ${card.value.name}`);
      const header = Buffer.from(headerText, "utf8");
      await vscode.workspace.fs.writeFile(uri, header);
   }

   const name = toRelative(folder, uri.fsPath);
   const added: LessonMeta = place.virtualFolder.some ? { name, folder: place.virtualFolder.value } : { name };
   const written = await appendLessons(ctx.library, card.value, [added]);
   if (written) {
      const document = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(document, { preview: false });
   }
}

interface Place {
   directory: string;
   inside: Option<string>;
   virtualFolder: Option<string>;
}

function placeOf(node: Option<Node>, card: Card, jsonFolder: string): Place {
   const cardPlace: Place = card.isFolder
      ? { directory: card.uri.fsPath, inside: some(card.name), virtualFolder: none }
      : { directory: jsonFolder, inside: none, virtualFolder: none };
   if (!node.some || node.value.kind !== "folder") {
      return cardPlace;
   }
   const { folder } = node.value;
   const uri = option(folder.uri);
   if (folder.physical && uri.some) {
      return { directory: uri.value.fsPath, inside: some(folder.name), virtualFolder: none };
   }
   return { ...cardPlace, virtualFolder: some(folder.path) };
}
