import * as path from "path";
import * as vscode from "vscode";
import { CODE_URI_LIST_MIME, FILES_MIME, RESOURCE_URLS_MIME, TEXT_MIME, URI_LIST_MIME } from "../contracts";

const TEXT_MIMES = [URI_LIST_MIME, CODE_URI_LIST_MIME, TEXT_MIME];

export class UriListParser {
   async fromTransfer(dataTransfer: vscode.DataTransfer): Promise<vscode.Uri[]> {
      const found: vscode.Uri[] = [];
      for (const mime of TEXT_MIMES) {
         const text = await textOf(dataTransfer, mime);
         const parsed = this.parse(text);
         found.push(...parsed);
      }
      const resourceText = await textOf(dataTransfer, RESOURCE_URLS_MIME);
      const resources = this.parseResources(resourceText);
      const files = filesOf(dataTransfer);
      found.push(...resources, ...files);
      return unique(found);
   }

   parse(text: string): vscode.Uri[] {
      const uris: vscode.Uri[] = [];
      for (const line of text.split(/\r?\n/)) {
         const trimmed = line.trim();
         if (!trimmed || trimmed.startsWith("#")) {
            continue;
         }
         const uri = toFileUri(trimmed);
         if (uri) {
            uris.push(uri);
         }
      }
      return uris;
   }

   parseResources(text: string): vscode.Uri[] {
      if (!text.trim()) {
         return [];
      }
      let parsed: unknown;
      try {
         parsed = JSON.parse(text);
      } catch {
         return this.parse(text);
      }
      if (!Array.isArray(parsed)) {
         return [];
      }
      const lines = parsed.filter((entry): entry is string => typeof entry === "string");
      const joined = lines.join("\n");
      return this.parse(joined);
   }
}

async function textOf(dataTransfer: vscode.DataTransfer, mime: string): Promise<string> {
   const item = dataTransfer.get(mime);
   if (!item) {
      return "";
   }
   try {
      const text = await item.asString();
      return typeof text === "string" ? text : "";
   } catch {
      return "";
   }
}

function filesOf(dataTransfer: vscode.DataTransfer): vscode.Uri[] {
   const uris: vscode.Uri[] = [];
   if (typeof dataTransfer.forEach !== "function") {
      return uris;
   }
   dataTransfer.forEach((item, mime) => {
      if (mime !== FILES_MIME) {
         return;
      }
      const file = item.asFile();
      const uri = file?.uri;
      if (uri && uri.scheme === "file") {
         uris.push(uri);
      }
   });
   return uris;
}

function toFileUri(text: string): vscode.Uri | undefined {
   const unquoted = text.replace(/^"(.*)"$/, "$1");
   if (/^[a-z][a-z0-9+.-]+:\/\//i.test(unquoted)) {
      try {
         const uri = vscode.Uri.parse(unquoted, true);
         return uri.scheme === "file" ? uri : undefined;
      } catch {
         return undefined;
      }
   }
   const absolute = path.isAbsolute(unquoted) || /^[a-z]:[\\/]/i.test(unquoted);
   return absolute ? vscode.Uri.file(unquoted) : undefined;
}

function unique(uris: vscode.Uri[]): vscode.Uri[] {
   const seen = new Set<string>();
   const kept: vscode.Uri[] = [];
   for (const uri of uris) {
      const key = uri.fsPath.replace(/\\/g, "/").toLowerCase();
      if (!seen.has(key)) {
         seen.add(key);
         kept.push(uri);
      }
   }
   return kept;
}
