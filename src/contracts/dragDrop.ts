export const TREE_MIME = "application/vnd.code.tree.libraryshelves";
export const URI_LIST_MIME = "text/uri-list";
export const CODE_URI_LIST_MIME = "application/vnd.code.uri-list";
export const RESOURCE_URLS_MIME = "resourceurls";
export const FILES_MIME = "files";
export const TEXT_MIME = "text/plain";
export const EXTERNAL_DROP_MIMES = [URI_LIST_MIME, CODE_URI_LIST_MIME, RESOURCE_URLS_MIME, FILES_MIME, TEXT_MIME];

export type DragRef =
   | { kind: "category"; json: string; name: string }
   | { kind: "card"; json: string; key: string }
   | { kind: "folder"; json: string; cardKey: string; path: string }
   | { kind: "lesson"; json: string; cardKey: string; name: string };
