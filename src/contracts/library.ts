import type { FileTypeMeta, PreviewValue } from "./preview";
import type { RowSetting } from "./row";
import type { BackgroundMeta, GraphMeta } from "./shelf";

export const LIBRARY_FILE = "library.shelf";
export const LEGACY_LIBRARY_FILE = "library.json";
export const SHELF_EXTENSION = ".shelf";
export const LIBRARY_GLOB = `**/{${LEGACY_LIBRARY_FILE},*${SHELF_EXTENSION}}`;

export function isLibraryFile(fsPath: string): boolean {
   const lower = fsPath.toLowerCase();
   const base = lower.slice(Math.max(lower.lastIndexOf("/"), lower.lastIndexOf("\\")) + 1);
   return base === LEGACY_LIBRARY_FILE || (base.endsWith(SHELF_EXTENSION) && base.length > SHELF_EXTENSION.length);
}
export const CATEGORIES_KEY = "$categories";
export const SCHEMA_KEY = "$schema";
export const CONTENTS_PREFIX = "$contents:";

export interface LessonMeta {
   name: string;
   order?: number;
   title?: string;
   description?: string;
   color?: string;
   tags?: string[];
   date?: string;
   preview?: PreviewValue;
   row?: RowSetting;
   dependsOn?: string[];
   folder?: string;
   hidden?: boolean;
}

export interface FolderMeta {
   name: string;
   path?: string;
   order?: number;
   description?: string;
   color?: string;
   icon?: string;
}

export interface CardMeta {
   category?: string;
   order?: number;
   title?: string;
   description?: string;
   date?: string;
   color?: string;
   icon?: string;
   lessons?: LessonMeta[];
   folders?: FolderMeta[];
   preview?: PreviewValue;
   row?: RowSetting;
   dependsOn?: string[];
   position?: { x: number; y: number };
}

export interface CategoryMeta {
   icon?: string;
   color?: string;
   order?: number;
   description?: string;
   date?: string;
   preview?: PreviewValue;
   row?: RowSetting;
}

export interface LibraryFile {
   cards: Record<string, CardMeta>;
   categories: Record<string, CategoryMeta>;
   fileTypes: Record<string, FileTypeMeta>;
   background?: BackgroundMeta;
   graph?: GraphMeta;
}

export type JsonPath = (string | number)[];
