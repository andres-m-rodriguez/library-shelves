import { parse as parseJsonc, printParseErrorCode, type ParseError } from "jsonc-parser";
import {
   BACKGROUND_FITS,
   BACKGROUND_KEY,
   type BackgroundMeta,
   GRAPH_DIRECTIONS,
   GRAPH_EDGES,
   GRAPH_KEY,
   type GraphMeta,
   CATEGORIES_KEY,
   FILE_TYPES_KEY,
   SCHEMA_KEY,
   type CardMeta,
   type CategoryMeta,
   type FileTypeMeta,
   type FolderMeta,
   type LessonMeta,
   type LibraryFile,
   type ParseIssue,
   type ParseResult,
} from "../contracts";

export class LibraryFileParser {
   parseRoot(text: string): Record<string, unknown> {
      const errors: ParseError[] = [];
      const parsed: unknown = parseJsonc(text, errors, { allowTrailingComma: true });
      if (errors.length) {
         const first = errors[0];
         const line = text.slice(0, first.offset).split("\n").length;
         throw new Error(`${printParseErrorCode(first.error)} at line ${line}`);
      }
      if (!isPlainObject(parsed)) {
         throw new Error("expected an object whose keys are module files");
      }
      return parsed;
   }

   parse(text: string): ParseResult<LibraryFile> {
      return this.fromRoot(this.parseRoot(text));
   }

   fromRoot(root: Record<string, unknown>): ParseResult<LibraryFile> {
      const value: LibraryFile = { cards: {}, categories: {}, fileTypes: {} };
      const issues: ParseIssue[] = [];
      for (const [key, raw] of Object.entries(root)) {
         if (key === SCHEMA_KEY) {
            continue;
         }
         if (key === CATEGORIES_KEY) {
            this.readCategories(raw, value, issues);
            continue;
         }
         if (key === FILE_TYPES_KEY) {
            this.readFileTypes(raw, value, issues);
            continue;
         }
         if (key === BACKGROUND_KEY) {
            if (isPlainObject(raw)) {
               value.background = this.backgroundOf(root);
            } else {
               issues.push({ message: `${BACKGROUND_KEY} must be an object with an image` });
            }
            continue;
         }
         if (key === GRAPH_KEY) {
            if (isPlainObject(raw)) {
               value.graph = this.graphOf(root);
            } else {
               issues.push({ message: `${GRAPH_KEY} must be an object` });
            }
            continue;
         }
         if (this.isCardMeta(raw)) {
            value.cards[key] = raw;
         } else {
            issues.push({ message: `"${key}" is not a module: expected an object with an optional lessons array and an optional folders array` });
         }
      }
      return { value, issues };
   }

   *cards(root: Record<string, unknown>): IterableIterator<[string, CardMeta]> {
      for (const [key, raw] of Object.entries(root)) {
         if (key !== SCHEMA_KEY && key !== CATEGORIES_KEY && key !== FILE_TYPES_KEY && key !== BACKGROUND_KEY && key !== GRAPH_KEY && this.isCardMeta(raw)) {
            yield [key, raw];
         }
      }
   }

   categoriesOf(root: Record<string, unknown>): Record<string, CategoryMeta> {
      const block = root[CATEGORIES_KEY];
      const categories: Record<string, CategoryMeta> = {};
      if (!isPlainObject(block)) {
         return categories;
      }
      for (const [name, raw] of Object.entries(block)) {
         if (this.isCategoryMeta(raw)) {
            categories[name] = raw;
         }
      }
      return categories;
   }

   // Keeps only the background settings that are usable; anything malformed is dropped.
   backgroundOf(root: Record<string, unknown>): BackgroundMeta {
      const block = root[BACKGROUND_KEY];
      const background: BackgroundMeta = {};
      if (!isPlainObject(block)) {
         return background;
      }
      if (typeof block.image === "string" && block.image.trim()) {
         background.image = block.image.trim();
      }
      if (typeof block.dim === "number" && Number.isFinite(block.dim)) {
         background.dim = Math.min(1, Math.max(0, block.dim));
      }
      const fit = BACKGROUND_FITS.find((known) => known === block.fit);
      if (fit) {
         background.fit = fit;
      }
      return background;
   }

   // Keeps only the graph settings that are usable.
   graphOf(root: Record<string, unknown>): GraphMeta {
      const block = root[GRAPH_KEY];
      const graph: GraphMeta = {};
      if (!isPlainObject(block)) {
         return graph;
      }
      const direction = GRAPH_DIRECTIONS.find((known) => known === block.direction);
      if (direction) {
         graph.direction = direction;
      }
      const edges = GRAPH_EDGES.find((known) => known === block.edges);
      if (edges) {
         graph.edges = edges;
      }
      return graph;
   }

   categoryKey(root: Record<string, unknown>, name: string): string | undefined {
      const wanted = name.trim().toLowerCase();
      return Object.keys(this.categoriesOf(root)).find((key) => key.trim().toLowerCase() === wanted);
   }

   lessonIndex(root: Record<string, unknown>, cardKey: string, lessonName: string): number {
      const card = root[cardKey];
      if (!this.isCardMeta(card) || !card.lessons) {
         return -1;
      }
      return card.lessons.findIndex((lesson) => lesson.name === lessonName);
   }

   isCardMeta(value: unknown): value is CardMeta {
      if (!isPlainObject(value)) {
         return false;
      }
      const { lessons, folders } = value as CardMeta;
      const lessonsFine = lessons === undefined || (Array.isArray(lessons) && lessons.every((l) => this.isLessonMeta(l)));
      const foldersFine = folders === undefined || (Array.isArray(folders) && folders.every((f) => this.isFolderMeta(f)));
      return lessonsFine && foldersFine;
   }

   isLessonMeta(value: unknown): value is LessonMeta {
      return isPlainObject(value) && typeof value.name === "string";
   }

   isFolderMeta(value: unknown): value is FolderMeta {
      return isPlainObject(value) && typeof value.name === "string";
   }

   isCategoryMeta(value: unknown): value is CategoryMeta {
      return isPlainObject(value);
   }

   isFileTypeMeta(value: unknown): value is FileTypeMeta {
      return isPlainObject(value);
   }

   fileTypesOf(root: Record<string, unknown>): Record<string, FileTypeMeta> {
      const block = root[FILE_TYPES_KEY];
      const fileTypes: Record<string, FileTypeMeta> = {};
      if (!isPlainObject(block)) {
         return fileTypes;
      }
      for (const [extension, raw] of Object.entries(block)) {
         if (this.isFileTypeMeta(raw)) {
            fileTypes[extension] = raw;
         }
      }
      return fileTypes;
   }

   private readFileTypes(raw: unknown, into: LibraryFile, issues: ParseIssue[]): void {
      if (!isPlainObject(raw)) {
         issues.push({ message: `${FILE_TYPES_KEY} must be an object keyed by file extension` });
         return;
      }
      for (const [extension, meta] of Object.entries(raw)) {
         if (this.isFileTypeMeta(meta)) {
            into.fileTypes[extension] = meta;
         } else {
            issues.push({ message: `${FILE_TYPES_KEY}["${extension}"] must be an object` });
         }
      }
   }

   private readCategories(raw: unknown, into: LibraryFile, issues: ParseIssue[]): void {
      if (!isPlainObject(raw)) {
         issues.push({ message: `${CATEGORIES_KEY} must be an object keyed by category name` });
         return;
      }
      for (const [name, meta] of Object.entries(raw)) {
         if (this.isCategoryMeta(meta)) {
            into.categories[name] = meta;
         } else {
            issues.push({ message: `${CATEGORIES_KEY}["${name}"] must be an object` });
         }
      }
   }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
   return typeof value === "object" && value !== null && !Array.isArray(value);
}
