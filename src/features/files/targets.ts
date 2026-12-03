import type * as vscode from "vscode";
import type { Node } from "../../contracts";
import { compact, none, option, some, type Option } from "../../option";

export type FileRow = Extract<Node, { kind: "card" | "lesson" }>;

export function isFileRow(node: Node): node is FileRow {
   return node.kind === "card" || node.kind === "lesson";
}

export function fileOf(node: Node): Option<vscode.Uri> {
   switch (node.kind) {
      case "card":
         return node.card.categoryContents === true ? none : some(node.card.uri);
      case "lesson":
         return some(node.lesson.uri);
      case "folder":
         return node.folder.physical ? option(node.folder.uri) : none;
      case "category":
      case "day":
         return none;
   }
}

export function existsOnDisk(node: FileRow): boolean {
   return node.kind === "card" ? node.card.exists : node.lesson.exists;
}

export function isFolderRow(node: FileRow): boolean {
   return node.kind === "card" && node.card.isFolder;
}

export function filePathsOf(nodes: Node[]): string[] {
   const files = nodes.map(fileOf);
   const uris = compact(files);
   const paths = uris.map((uri) => uri.fsPath);
   return [...new Set(paths)];
}
