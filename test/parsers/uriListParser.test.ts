import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import type * as vscode from "vscode";
import { UriListParser } from "../../src/parsers/uriListParser";

const parser = new UriListParser();

function transferOf(items: Record<string, string>): vscode.DataTransfer {
   const get = (mime: string) => {
      const text = items[mime];
      return text === undefined ? undefined : { asString: async () => text };
   };
   const transfer = { get };
   return transfer as unknown as vscode.DataTransfer;
}

function pathsOf(uris: vscode.Uri[]): string[] {
   return uris.map((uri) => uri.fsPath);
}

describe("UriListParser.fromTransfer", () => {
   test("reads a uri list", async () => {
      const transfer = transferOf({ "text/uri-list": "file://C:/lib/a.cs\r\nfile://C:/lib/b.cs" });
      const uris = await parser.fromTransfer(transfer);
      assert.deepEqual(pathsOf(uris), ["C:/lib/a.cs", "C:/lib/b.cs"]);
   });

   test("reads the resource list editor tabs and search results send", async () => {
      const resources = JSON.stringify(["file://C:/lib/a.cs"]);
      const transfer = transferOf({ resourceurls: resources });
      const uris = await parser.fromTransfer(transfer);
      assert.deepEqual(pathsOf(uris), ["C:/lib/a.cs"]);
   });

   test("reads plain absolute paths and skips other text", async () => {
      const transfer = transferOf({ "text/plain": "C:\\lib\\a.cs\nsome words\nhttps://example.com/page" });
      const uris = await parser.fromTransfer(transfer);
      assert.deepEqual(pathsOf(uris), ["C:\\lib\\a.cs"]);
   });

   test("lists a file once when several kinds carry it", async () => {
      const transfer = transferOf({ "text/uri-list": "file://C:/lib/a.cs", "application/vnd.code.uri-list": "file://C:/lib/a.cs" });
      const uris = await parser.fromTransfer(transfer);
      assert.deepEqual(pathsOf(uris), ["C:/lib/a.cs"]);
   });

   test("reads files dropped from outside VS Code", async () => {
      const uri = { scheme: "file", fsPath: "C:/lib/a.cs" };
      const item = { asFile: () => ({ name: "a.cs", uri }) };
      const forEach = (callback: (item: unknown, mime: string) => void) => callback(item, "files");
      const transfer = { get: () => undefined, forEach };
      const uris = await parser.fromTransfer(transfer as unknown as vscode.DataTransfer);
      assert.deepEqual(pathsOf(uris), ["C:/lib/a.cs"]);
   });
});
