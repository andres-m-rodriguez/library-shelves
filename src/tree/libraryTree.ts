import * as path from "path";
import * as vscode from "vscode";
import {
   isLibraryFile,
   LIBRARY_FILE,
   LIBRARY_GLOB,
   TREE_MIME,
   URI_LIST_MIME,
   EXTERNAL_DROP_MIMES,
   type BackgroundMeta,
   type Card,
   type CardMeta,
   type Category,
   type CategoryMeta,
   type CategoryNode,
   type Day,
   type DragRef,
   type FileTypeMeta,
   type FolderMeta,
   type GraphMeta,
   type HoverRef,
   type IconCatalog,
   type Lesson,
   type LessonFolder,
   type Node,
   type PreviewConfig,
   type PreviewValue,
   type RowConfig,
   type RowPart,
   type RowSetting,
   type ViewMode,
} from "../contracts";
import { dayKey, dayLabel, longDate } from "../dates";
import {
   allFolders,
   buildCardContents,
   byOrderThenName,
   contentsCategory,
   contentsKey,
   findFolder,
   isContentsKey,
   isInside,
   isSkippedFolder,
   lessonCount,
   normalizeFolderPath,
   pathKey,
   residentFolder,
   rootFolderValue,
   rootLessons,
   scannedDirectories,
   type Claims,
} from "../library/cardContents";
import { isDirectory, statOrUndefined, toRelative } from "../library/files";
import { planFolderMoves, writeFolderMoves } from "../library/folderMoves";
import { EMPTY_CATALOG } from "../library/icons";
import { readMapping } from "../library/jsonDocument";
import { fileTypeMeta, resolvePreview } from "../library/preview";
import { appliesToChildren, appliesToSelf, formatDay, resolveRow } from "../library/rows";
import { writeCardOrder, writeCategoryOrder, writeFolderEntries, writeLessonDate, writeLessonOrder, type FolderValues } from "../library/writes";
import { parsers } from "../parsers";
import { HoverCards } from "./hoverCards";
import { nodeId } from "./nodeId";

export const LIBRARY_SCHEME = "library";

type CategoryRef = Extract<DragRef, { kind: "category" }>;
type CardRef = Extract<DragRef, { kind: "card" }>;
type FolderRef = Extract<DragRef, { kind: "folder" }>;
type LessonRef = Extract<DragRef, { kind: "lesson" }>;
type RowNode = Extract<Node, { kind: "card" | "lesson" }>;

interface LayerMeta {
   preview?: PreviewValue;
}

interface RowMeta {
   title?: string;
}

interface LoadedLibrary {
   jsonUri: vscode.Uri;
   folder: string;
   cards: Record<string, CardMeta>;
}

interface MovingLesson {
   name: string;
   uri: vscode.Uri;
   folderPath: string | undefined;
}

interface Destination {
   path: string;
   label: string;
   physical: boolean;
}

interface KnownCategory {
   meta: CategoryMeta;
   jsonUri: vscode.Uri;
   written: string;
}

export class LibraryTree
   implements vscode.TreeDataProvider<Node>, vscode.TreeDragAndDropController<Node>, vscode.FileDecorationProvider
{
   private readonly changed = new vscode.EventEmitter<Node | undefined>();
   readonly onDidChangeTreeData = this.changed.event;

   private readonly decorationsChanged = new vscode.EventEmitter<undefined>();
   readonly onDidChangeFileDecorations = this.decorationsChanged.event;

   readonly dragMimeTypes = [TREE_MIME, URI_LIST_MIME];
   readonly dropMimeTypes = [TREE_MIME, ...EXTERNAL_DROP_MIMES];

   libraries: vscode.Uri[] = [];
   cards: Card[] = [];
   categories: Category[] = [];
   uncategorized: Card[] = [];
   topLevel: Card[] = [];
   days: Day[] = [];

   filter: ((node: Node) => boolean) | undefined;

   mode: ViewMode = "category";
   icons: IconCatalog = EMPTY_CATALOG;

   private readonly decorated = new Map<string, string | undefined>();
   private readonly hoverCards = new HoverCards();
   fileTypes = new Map<string, Record<string, FileTypeMeta>>();
   // Keyed by the lower-cased path of the library file.
   backgrounds = new Map<string, BackgroundMeta>();
   graphs = new Map<string, GraphMeta>();

   refresh(): void {
      this.changed.fire(undefined);
      this.decorationsChanged.fire(undefined);
   }

   private visible(nodes: Node[]): Node[] {
      const f = this.filter;
      if (!f) {
         return nodes;
      }
      const keep = (node: Node): boolean => f(node) || this.getChildren(node).length > 0;
      return nodes.filter(keep);
   }

   async load(): Promise<void> {
      const cards: Card[] = [];
      const categoryMeta = new Map<string, KnownCategory>();
      const jsonFiles = await vscode.workspace.findFiles(LIBRARY_GLOB, "**/node_modules/**");
      this.fileTypes.clear();
      this.backgrounds.clear();
      this.graphs.clear();

      const libraries: LoadedLibrary[] = [];
      const claims: Claims = { cards: new Set<string>(), listed: new Set<string>() };
      for (const jsonUri of jsonFiles) {
         const folder = path.dirname(jsonUri.fsPath);
         const mapping = await readMapping(jsonUri);
         this.fileTypes.set(jsonUri.fsPath, mapping.fileTypes);
         if (mapping.graph) {
            this.graphs.set(jsonUri.fsPath.toLowerCase(), mapping.graph);
         }
         if (mapping.background) {
            this.backgrounds.set(jsonUri.fsPath.toLowerCase(), mapping.background);
         }
         for (const [name, meta] of Object.entries(mapping.categories)) {
            categoryMeta.set(name.trim().toLowerCase(), { meta, jsonUri, written: name.trim() });
         }
         for (const [key, meta] of Object.entries(mapping.cards)) {
            if (!isContentsKey(key)) {
               const cardPath = path.resolve(folder, key);
               claims.cards.add(pathKey(cardPath));
            }
            for (const lessonMeta of meta.lessons ?? []) {
               if (lessonMeta.hidden !== true) {
                  const lessonPath = path.resolve(folder, lessonMeta.name);
                  claims.listed.add(pathKey(lessonPath));
               }
            }
         }
         libraries.push({ jsonUri, folder, cards: mapping.cards });
      }

      for (const { jsonUri, folder, cards: listedCards } of libraries) {
         for (const [key, meta] of Object.entries(listedCards)) {
            if (isContentsKey(key)) {
               const holder = contentsCard(jsonUri, key, meta);
               await buildCardContents(holder, claims);
               cards.push(holder);
               continue;
            }
            const cardPath = path.resolve(folder, key);
            const cardUri = vscode.Uri.file(cardPath);
            const cardStat = await statOrUndefined(cardUri);
            const card: Card = {
               uri: cardUri,
               name: path.basename(cardUri.fsPath),
               exists: !!cardStat,
               isFolder: !!cardStat && (cardStat.type & vscode.FileType.Directory) !== 0,
               day: meta.date ?? dayKey(cardStat?.mtime ?? 0),
               meta,
               lessons: [],
               folders: [],
               jsonUri,
               key,
            };
            await buildCardContents(card, claims);
            cards.push(card);
         }
      }

      cards.sort(byOrderThenName);

      const categories = new Map<string, Category>();
      const uncategorized: Card[] = [];
      const topLevel: Card[] = [];
      for (const card of cards) {
         const name = card.meta.category?.trim();
         if (!name) {
            const siblings = card.categoryContents ? topLevel : uncategorized;
            siblings.push(card);
            continue;
         }
         let category = categories.get(name.toLowerCase());
         if (!category) {
            const known = categoryMeta.get(name.toLowerCase());
            category = { name, cards: [], meta: known?.meta ?? {}, jsonUri: known?.jsonUri ?? card.jsonUri };
            categories.set(name.toLowerCase(), category);
         }
         if (!card.categoryContents) {
            category.cards.push(card);
         } else if (!category.contents) {
            category.contents = card;
         }
      }

      for (const [name, known] of categoryMeta) {
         if (!categories.has(name)) {
            categories.set(name, { name: known.written, cards: [], meta: known.meta, jsonUri: known.jsonUri });
         }
      }
      for (const category of categories.values()) {
         if (!category.contents) {
            const key = contentsKey(category.name);
            category.contents = contentsCard(category.jsonUri, key, {});
         }
      }

      const days = new Map<string, Day>();
      for (const card of cards) {
         for (const lesson of card.lessons) {
            const day = days.get(lesson.day) ?? { key: lesson.day, lessons: [] };
            day.lessons.push(lesson);
            days.set(lesson.day, day);
         }
      }
      for (const day of days.values()) {
         day.lessons.sort((a, b) => byOrderThenName(a.card, b.card) || byOrderThenName(a, b));
      }

      this.libraries = jsonFiles;
      this.cards = cards;
      this.categories = [...categories.values()].sort((a, b) => {
         const orderA = a.meta.order ?? Number.MAX_SAFE_INTEGER;
         const orderB = b.meta.order ?? Number.MAX_SAFE_INTEGER;
         return orderA - orderB || a.name.localeCompare(b.name);
      });
      this.uncategorized = uncategorized;
      this.topLevel = topLevel;
      this.days = [...days.values()].sort((a, b) => b.key.localeCompare(a.key));
      this.decorated.clear();
      this.changed.fire(undefined);
      this.decorationsChanged.fire(undefined);
   }

   getChildren(node?: Node): Node[] {
      return this.visible(this.children(node));
   }

   private children(node?: Node): Node[] {
      if (!node) {
         switch (this.mode) {
            case "category": {
               const folders = this.topLevel.flatMap((holder) => holder.folders);
               const lessons = this.topLevel.flatMap(rootLessons);
               return [
                  ...this.categories.map((category): Node => ({ kind: "category", category })),
                  ...folders.map((folder): Node => ({ kind: "folder", folder })),
                  ...this.uncategorized.map((card): Node => ({ kind: "card", card })),
                  ...lessons.map((lesson): Node => ({ kind: "lesson", lesson })),
               ];
            }
            case "day":
               return this.days.map((day): Node => ({ kind: "day", day }));
            case "alphabetical":
               return this.alphabetical();
         }
      }
      switch (node.kind) {
         case "category": {
            const cards = node.category.cards.map((card): Node => ({ kind: "card", card }));
            const contents = node.category.contents;
            if (!contents) {
               return cards;
            }
            const folders = contents.folders.map((folder): Node => ({ kind: "folder", folder }));
            const lessons = rootLessons(contents).map((lesson): Node => ({ kind: "lesson", lesson }));
            return [...folders, ...cards, ...lessons];
         }
         case "day":
            return node.day.lessons.map((lesson) => ({ kind: "lesson", lesson }));
         case "card": {
            const folders = node.card.folders.map((folder): Node => ({ kind: "folder", folder }));
            const lessons = rootLessons(node.card).map((lesson): Node => ({ kind: "lesson", lesson }));
            return [...folders, ...lessons];
         }
         case "folder": {
            const folders = node.folder.folders.map((folder): Node => ({ kind: "folder", folder }));
            const lessons = node.folder.lessons.map((lesson): Node => ({ kind: "lesson", lesson }));
            return [...folders, ...lessons];
         }
         case "lesson":
            return [];
      }
   }

   private alphabetical(): Node[] {
      const named: { name: string; node: Node }[] = [];
      for (const card of this.cards) {
         if (!card.categoryContents) {
            named.push({ name: card.name, node: { kind: "card", card } });
            continue;
         }
         for (const folder of card.folders) {
            named.push({ name: folder.name, node: { kind: "folder", folder } });
         }
         for (const lesson of rootLessons(card)) {
            named.push({ name: path.basename(lesson.uri.fsPath), node: { kind: "lesson", lesson } });
         }
      }
      named.sort((a, b) => a.name.localeCompare(b.name, [], { numeric: true }));
      return named.map((entry) => entry.node);
   }

   watchesPath(uri: vscode.Uri): boolean {
      const key = pathKey(uri.fsPath);
      for (const card of this.cards) {
         for (const directory of scannedDirectories(card)) {
            if (!key.startsWith(`${directory}/`)) {
               continue;
            }
            const inside = key.slice(directory.length + 1).split("/");
            const parents = inside.slice(0, -1);
            if (!parents.some(isSkippedFolder)) {
               return true;
            }
         }
      }
      return false;
   }

   getTreeItem(node: Node): vscode.TreeItem {
      switch (node.kind) {
         case "category": {
            const { category } = node;
            const item = new vscode.TreeItem(category.name, vscode.TreeItemCollapsibleState.Expanded);
            item.id = nodeId(node);
            item.iconPath = vscode.ThemeIcon.Folder;
            item.contextValue = "category";
            const row = this.rowFor(node);
            item.description = categoryDescription(category, row);
            const icon = category.meta.color && !category.meta.icon ? "$(folder)" : category.meta.icon;
            this.applyIcon(item, icon, category.meta.color, `category/${item.id}`);
            return item;
         }
         case "day": {
            const { day } = node;
            const item = new vscode.TreeItem(dayLabel(day.key), vscode.TreeItemCollapsibleState.Expanded);
            item.id = nodeId(node);
            item.iconPath = new vscode.ThemeIcon("calendar");
            item.contextValue = "day";
            item.description = dayLabel(day.key) === longDate(day.key) ? "" : longDate(day.key);
            return item;
         }
         case "card": {
            const { card } = node;
            const resource = card.uri.with({ scheme: LIBRARY_SCHEME });
            const item = new vscode.TreeItem(resource, vscode.TreeItemCollapsibleState.Expanded);
            item.iconPath = card.isFolder ? vscode.ThemeIcon.Folder : vscode.ThemeIcon.File;
            const row = this.rowFor(node);
            item.label = titleLabel(row, card.meta) ?? card.name;
            item.id = nodeId(node);
            item.command = card.isFolder
               ? { command: "revealInExplorer", title: "Reveal", arguments: [card.uri] }
               : { command: "vscode.open", title: "Open", arguments: [card.uri] };
            item.contextValue = "card";
            item.description = card.exists ? this.rowDescription(node, row) : "missing";
            if (!card.exists) {
               item.tooltip = "The library lists this module, but the file or folder does not exist";
            }
            this.applyIcon(item, card.meta.icon, card.meta.color, `card/${this.cards.indexOf(card)}`, card.isFolder);
            return item;
         }
         case "folder": {
            const { folder } = node;
            const item = new vscode.TreeItem(folder.name, vscode.TreeItemCollapsibleState.Expanded);
            item.id = nodeId(node);
            item.iconPath = folder.physical ? vscode.ThemeIcon.Folder : new vscode.ThemeIcon("folder");
            item.contextValue = folder.physical ? "folderPhysical" : "folderVirtual";
            item.description = folderDescription(folder);
            if (folder.physical && folder.uri) {
               item.command = { command: "revealInExplorer", title: "Reveal", arguments: [folder.uri] };
            }
            if (folder.physical && !folder.exists) {
               item.tooltip = "The library lists this folder, but the directory does not exist";
            }
            const icon = folder.meta.color && !folder.meta.icon ? "$(folder)" : folder.meta.icon;
            this.applyIcon(item, icon, folder.meta.color, `folder/${item.id}`, true);
            return item;
         }
         case "lesson": {
            const { lesson } = node;
            const resource = lesson.uri.with({ scheme: LIBRARY_SCHEME });
            const item = new vscode.TreeItem(resource, vscode.TreeItemCollapsibleState.None);
            item.id = nodeId(node);
            const row = this.rowFor(node);
            item.label = titleLabel(row, lesson.meta);
            item.command = { command: "vscode.open", title: "Open", arguments: [lesson.uri] };
            item.contextValue = "lesson";
            item.description = lesson.exists ? this.rowDescription(node, row) : "missing";
            if (!lesson.exists) {
               item.tooltip = "The library lists this file, but it does not exist. Renamed outside VS Code?";
            }
            return item;
         }
      }
   }

   async resolveTreeItem(item: vscode.TreeItem, node: Node, token: vscode.CancellationToken): Promise<vscode.TreeItem> {
      if (item.tooltip !== undefined) {
         return item;
      }
      const config = this.previewFor(node);
      const hover = await this.hoverCards.build(node, config);
      if (!token.isCancellationRequested) {
         item.tooltip = hover ?? "";
      }
      return item;
   }

   previewFor(node: Node): PreviewConfig {
      return resolvePreview(this.previewLayers(node));
   }

   previewLayers(node: Node): (PreviewValue | undefined)[] {
      return this.layersOf(node, (meta) => meta.preview);
   }

   rowFor(node: Node): RowConfig {
      return resolveRow(this.rowLayers(node));
   }

   rowLayers(node: Node): (RowSetting | undefined)[] {
      switch (node.kind) {
         case "lesson": {
            const { lesson } = node;
            const fileType = fileTypeMeta(this.fileTypesOf(lesson.card.jsonUri), lesson.uri.fsPath);
            const categoryRow = this.categoryOfCard(lesson.card)?.meta.row;
            const cardRow = lesson.card.meta.row;
            return [fileType?.row, inheritedRow(categoryRow), inheritedRow(cardRow), lesson.meta.row];
         }
         case "card": {
            const { card } = node;
            const fileType = fileTypeMeta(this.fileTypesOf(card.jsonUri), card.uri.fsPath);
            const categoryRow = this.categoryOfCard(card)?.meta.row;
            return [fileType?.row, inheritedRow(categoryRow), ownRow(card.meta.row)];
         }
         case "folder": {
            const { card } = node.folder;
            const categoryRow = this.categoryOfCard(card)?.meta.row;
            return [inheritedRow(categoryRow), inheritedRow(card.meta.row)];
         }
         case "category":
            return [ownRow(node.category.meta.row)];
         case "day":
            return [];
      }
   }

   private layersOf<T>(node: Node, pick: (meta: LayerMeta) => T | undefined): (T | undefined)[] {
      return this.layerMetas(node).map((meta) => (meta === undefined ? undefined : pick(meta)));
   }

   private layerMetas(node: Node): (LayerMeta | undefined)[] {
      switch (node.kind) {
         case "lesson": {
            const { lesson } = node;
            const fileType = fileTypeMeta(this.fileTypesOf(lesson.card.jsonUri), lesson.uri.fsPath);
            return [fileType, this.categoryOfCard(lesson.card)?.meta, lesson.card.meta, lesson.meta];
         }
         case "card": {
            const { card } = node;
            const fileType = fileTypeMeta(this.fileTypesOf(card.jsonUri), card.uri.fsPath);
            return [fileType, this.categoryOfCard(card)?.meta, card.meta];
         }
         case "folder":
            return [this.categoryOfCard(node.folder.card)?.meta, node.folder.card.meta];
         case "category":
            return [node.category.meta];
         case "day":
            return [];
      }
   }

   private fileTypesOf(jsonUri: vscode.Uri): Record<string, FileTypeMeta> {
      return this.fileTypes.get(jsonUri.fsPath) ?? {};
   }

   private rowDescription(node: RowNode, row: RowConfig): string {
      const meta = node.kind === "card" ? node.card.meta : node.lesson.meta;
      const labelled = labelPart(row, meta);
      const shown = row.parts.filter((part) => part !== labelled);
      const values = shown.map((part) => this.partValue(node, part, row));
      const cardName = node.kind === "lesson" && this.mode === "day" ? node.lesson.card.name : undefined;
      return joinParts([cardName, ...values]);
   }

   private partValue(node: RowNode, part: RowPart, row: RowConfig): string | undefined {
      if (node.kind === "card") {
         return cardPartValue(node.card, part, row);
      }
      const showDate = this.mode !== "day";
      return lessonPartValue(node.lesson, part, row, showDate);
   }

   resolveRef(ref: HoverRef): Node | undefined {
      switch (ref.kind) {
         case "card": {
            const card = this.findCard(ref.json, ref.key);
            return card ? { kind: "card", card } : undefined;
         }
         case "folder": {
            const card = this.findCard(ref.json, ref.cardKey);
            const folder = card ? findFolder(card, ref.path) : undefined;
            return folder ? { kind: "folder", folder } : undefined;
         }
         case "lesson": {
            const lesson = this.findLesson(ref);
            return lesson ? { kind: "lesson", lesson } : undefined;
         }
         case "category": {
            const wanted = ref.name.trim().toLowerCase();
            const category = this.categories.find((c) => c.name.toLowerCase() === wanted && c.jsonUri.fsPath === ref.json);
            return category ? { kind: "category", category } : undefined;
         }
      }
   }

   private applyIcon(item: vscode.TreeItem, rawIcon: string | undefined, color: string | undefined, slot: string, isFolder = false): void {
      const spec = parsers.iconSpec.parse(rawIcon);
      if (!spec) {
         return;
      }
      if (spec.kind === "codicon") {
         item.iconPath = color ? new vscode.ThemeIcon(spec.name, parsers.color.toThemeColor(color)) : new vscode.ThemeIcon(spec.name);
         return;
      }
      const display = this.icons.display.get(spec.id);
      if (!display) {
         item.tooltip = `Icon "${spec.id}" is not in the active icon theme`;
         return;
      }
      const fake = vscode.Uri.from({ scheme: LIBRARY_SCHEME, path: `/icon/${slot}/${display.name}` });
      item.resourceUri = fake;
      item.iconPath = display.kind === "folder" || isFolder ? vscode.ThemeIcon.Folder : vscode.ThemeIcon.File;
      this.decorated.set(fake.toString(), color);
   }

   provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
      if (uri.scheme !== LIBRARY_SCHEME) {
         return undefined;
      }
      if (this.decorated.has(uri.toString())) {
         const color = this.decorated.get(uri.toString());
         return color ? { color: parsers.color.toThemeColor(color), propagate: false } : undefined;
      }
      const target = uri.fsPath.toLowerCase();
      for (const card of this.cards) {
         if (card.uri.fsPath.toLowerCase() === target && card.meta.color) {
            return { color: parsers.color.toThemeColor(card.meta.color), propagate: false };
         }
         const lesson = card.lessons.find((l) => l.uri.fsPath.toLowerCase() === target);
         if (lesson?.meta.color) {
            return { color: parsers.color.toThemeColor(lesson.meta.color), propagate: false };
         }
      }
      return undefined;
   }

   handleDrag(source: readonly Node[], dataTransfer: vscode.DataTransfer): void {
      const refs: DragRef[] = [];
      const uris: string[] = [];
      for (const node of source) {
         if (node.kind === "category") {
            refs.push({ kind: "category", json: node.category.jsonUri.fsPath, name: node.category.name });
         } else if (node.kind === "card") {
            refs.push({ kind: "card", json: node.card.jsonUri.fsPath, key: node.card.key });
            uris.push(node.card.uri.toString());
         } else if (node.kind === "folder") {
            const { folder } = node;
            refs.push({ kind: "folder", json: folder.card.jsonUri.fsPath, cardKey: folder.card.key, path: folder.path });
         } else if (node.kind === "lesson") {
            const { lesson } = node;
            refs.push({ kind: "lesson", json: lesson.card.jsonUri.fsPath, cardKey: lesson.card.key, name: lesson.meta.name });
            uris.push(lesson.uri.toString());
         }
      }
      if (!refs.length) {
         return;
      }
      const treeItem = new vscode.DataTransferItem(refs);
      dataTransfer.set(TREE_MIME, treeItem);
      if (uris.length) {
         const uriListItem = new vscode.DataTransferItem(uris.join("\r\n"));
         dataTransfer.set(URI_LIST_MIME, uriListItem);
      }
   }

   async handleDrop(target: Node | undefined, dataTransfer: vscode.DataTransfer): Promise<void> {
      if (!target) {
         await this.dropOnEmptySpace(dataTransfer);
         return;
      }
      const internalRefs = parsers.dragRef.fromTransfer(dataTransfer);
      const refs = this.withoutNested(internalRefs ?? []);
      const external = internalRefs ? [] : await externalUris(dataTransfer);

      const categoryRefs = refs.filter((r): r is CategoryRef => r.kind === "category");
      if (categoryRefs.length) {
         await this.reorderCategories(target, categoryRefs);
         return;
      }
      if (target.kind === "category") {
         await this.dropIntoCategory(target, refs, external);
         return;
      }
      if (target.kind === "day") {
         await this.dropOnDay(target.day, refs, external);
         return;
      }
      const card = cardOfTarget(target);
      const cardRefs = refs.filter((r): r is CardRef => r.kind === "card");
      if (cardRefs.length && card.categoryContents) {
         const category = this.categoryOfCard(card);
         if (category) {
            await this.dropOnCategory(category, refs, []);
         } else {
            await this.moveCardsOutside(cardRefs);
         }
         return;
      }
      if (cardRefs.length) {
         await this.reorderCards(card, cardRefs);
         return;
      }
      const externalFiles = await filesOnly(external);
      const externalDirectories = external.filter((uri) => !externalFiles.includes(uri));
      await this.dropLessons(target, card, refs, externalFiles);
      await this.dropDirectories(target, card, externalDirectories);
      await this.dropFolders(target, card, refs);
   }

   private withoutNested(refs: DragRef[]): DragRef[] {
      const folderRefs = refs.filter((r): r is FolderRef => r.kind === "folder");
      const movesWithFolder = (json: string, cardKey: string, folderPath: string): boolean =>
         folderRefs.some((r) => r.json === json && r.cardKey === cardKey && isInside(folderPath, r.path));
      return refs.filter((ref) => {
         if (ref.kind === "folder") {
            const cut = ref.path.lastIndexOf("/");
            return cut < 0 || !movesWithFolder(ref.json, ref.cardKey, ref.path.slice(0, cut));
         }
         if (ref.kind === "lesson") {
            const lesson = this.findLesson(ref);
            return !lesson || !movesWithFolder(ref.json, ref.cardKey, lesson.folderPath);
         }
         return true;
      });
   }

   private async dropFolders(target: Node, card: Card, refs: DragRef[]): Promise<void> {
      const folders: LessonFolder[] = [];
      for (const ref of refs) {
         const owner = ref.kind === "folder" ? this.findCard(ref.json, ref.cardKey) : undefined;
         const folder = owner && ref.kind === "folder" ? findFolder(owner, ref.path) : undefined;
         if (folder) {
            folders.push(folder);
         }
      }
      const destination = destinationOf(target, card);
      const plan = planFolderMoves(folders, card, destination.path);
      if (plan.problems.length) {
         vscode.window.showWarningMessage(plan.problems.join(" "));
      }
      if (plan.transfers.length) {
         await writeFolderMoves(card.jsonUri, plan.transfers);
      }
   }

   private async moveOutside(refs: DragRef[]): Promise<void> {
      if (this.mode !== "category") {
         return;
      }
      const categoryRefs = refs.filter((r): r is CategoryRef => r.kind === "category");
      if (categoryRefs.length) {
         await this.moveCategoriesLast(categoryRefs);
         return;
      }
      const cardRefs = refs.filter((r): r is CardRef => r.kind === "card");
      await this.moveCardsOutside(cardRefs);
      const contentRefs = refs.filter((r) => r.kind === "lesson" || r.kind === "folder");
      for (const json of new Set(contentRefs.map((r) => r.json))) {
         const own = contentRefs.filter((r) => r.json === json);
         const holder = this.topLevelOf(json);
         const target: Node = { kind: "card", card: holder };
         await this.dropLessons(target, holder, own, []);
         await this.dropFolders(target, holder, own);
      }
   }

   private topLevelOf(json: string): Card {
      const existing = this.topLevel.find((holder) => holder.jsonUri.fsPath === json);
      const jsonUri = vscode.Uri.file(json);
      return existing ?? contentsCard(jsonUri, contentsKey(""), {});
   }

   private async moveCategoriesLast(refs: CategoryRef[]): Promise<void> {
      for (const json of new Set(refs.map((r) => r.json))) {
         const siblings = this.categories.filter((c) => c.jsonUri.fsPath === json);
         const moving = siblings.filter((c) => refs.some((r) => r.json === json && r.name === c.name));
         const staying = siblings.filter((c) => !moving.includes(c));
         const ordered = [...staying, ...moving].map((c) => c.name);
         const jsonUri = vscode.Uri.file(json);
         await writeCategoryOrder(jsonUri, ordered);
      }
   }

   private async moveCardsOutside(refs: CardRef[]): Promise<void> {
      for (const json of new Set(refs.map((r) => r.json))) {
         const moving = refs.filter((r) => r.json === json).map((r) => r.key);
         const siblings = this.uncategorized.filter((c) => c.jsonUri.fsPath === json).map((c) => c.key);
         const staying = siblings.filter((key) => !moving.includes(key));
         const jsonUri = vscode.Uri.file(json);
         await writeCardOrder(jsonUri, undefined, [...staying, ...moving]);
      }
   }

   private async dropOnDay(day: Day, refs: DragRef[], external: vscode.Uri[]): Promise<void> {
      const lessons: Lesson[] = [];
      for (const ref of refs) {
         const lesson = ref.kind === "lesson" ? this.findLesson(ref) : undefined;
         if (lesson) {
            lessons.push(lesson);
         }
      }
      const unknown: string[] = [];
      for (const uri of external) {
         const lesson = this.findLessonByUri(uri);
         if (lesson) {
            lessons.push(lesson);
         } else {
            unknown.push(path.basename(uri.fsPath));
         }
      }
      if (unknown.length) {
         const names = unknown.join(", ");
         vscode.window.showWarningMessage(`${names} is not an item of any module yet. Drop it on a module first, then onto a day.`);
      }
      for (const lesson of lessons) {
         await writeLessonDate(lesson, day.key);
      }
   }

   private async dropOnEmptySpace(dataTransfer: vscode.DataTransfer): Promise<void> {
      const internalRefs = parsers.dragRef.fromTransfer(dataTransfer);
      if (internalRefs) {
         await this.moveOutside(this.withoutNested(internalRefs));
         return;
      }
      const external = await externalUris(dataTransfer);
      const fresh = external.filter((uri) => !this.findCardByUri(uri));
      const byLibrary = new Map<string, { jsonUri: vscode.Uri; uris: vscode.Uri[] }>();
      const homeless: string[] = [];
      for (const uri of fresh) {
         const jsonUri = this.libraryFor(uri);
         if (!jsonUri) {
            homeless.push(path.basename(uri.fsPath));
            continue;
         }
         const group = byLibrary.get(jsonUri.fsPath) ?? { jsonUri, uris: [] };
         group.uris.push(uri);
         byLibrary.set(jsonUri.fsPath, group);
      }
      if (homeless.length) {
         const names = homeless.join(", ");
         vscode.window.showWarningMessage(`No ${LIBRARY_FILE} to add ${names} to. Drop it on a category, or onto the module it belongs to.`);
      }
      for (const { jsonUri, uris } of byLibrary.values()) {
         const folder = path.dirname(jsonUri.fsPath);
         const newKeys = uris.map((uri) => toRelative(folder, uri.fsPath));
         const staying = this.uncategorized.filter((c) => c.jsonUri.fsPath === jsonUri.fsPath).map((c) => c.key);
         await writeCardOrder(jsonUri, undefined, [...staying, ...newKeys]);
      }
   }

   private libraryFor(uri: vscode.Uri): vscode.Uri | undefined {
      const key = pathKey(uri.fsPath);
      const holds = (jsonUri: vscode.Uri): boolean => {
         const folder = pathKey(path.dirname(jsonUri.fsPath));
         return key.startsWith(`${folder}/`);
      };
      const holding = this.libraries.filter(holds);
      const deepestFirst = holding.sort((a, b) => b.fsPath.length - a.fsPath.length);
      const deepest = deepestFirst[0];
      if (deepest) {
         return deepest;
      }
      return this.libraries.length === 1 ? this.libraries[0] : undefined;
   }

   private async dropDirectories(target: Node, card: Card, directories: vscode.Uri[]): Promise<void> {
      if (!directories.length) {
         return;
      }
      const names = directories.map((uri) => path.basename(uri.fsPath));
      const destination = destinationOf(target, card);
      if (destination.physical) {
         const listed = names.join(", ");
         vscode.window.showWarningMessage(
            `${destination.label} is a folder on disk, so its items are the files inside it. Move ${listed} there in the Explorer instead.`,
         );
         return;
      }
      const jsonFolder = path.dirname(card.jsonUri.fsPath);
      const scanned = scannedDirectories(card);
      const takenNames = new Set(allFolders(card).map((folder) => folder.path.toLowerCase()));
      const entries: FolderMeta[] = [];
      const alreadyShown: string[] = [];
      for (const uri of directories) {
         const key = pathKey(uri.fsPath);
         const shown = scanned.some((dir) => key === dir || key.startsWith(`${dir}/`));
         const base = normalizeFolderPath(path.basename(uri.fsPath));
         const name = destination.path ? `${destination.path}/${base}` : base;
         if (shown || takenNames.has(name.toLowerCase())) {
            alreadyShown.push(base);
            continue;
         }
         takenNames.add(name.toLowerCase());
         const relative = toRelative(jsonFolder, uri.fsPath) || ".";
         entries.push({ name, path: relative });
      }
      if (alreadyShown.length) {
         const listed = alreadyShown.join(", ");
         vscode.window.showInformationMessage(`${listed} is already a folder in ${card.name}.`);
      }
      if (entries.length) {
         await writeFolderEntries(card.jsonUri, card.key, entries);
      }
   }

   private async dropIntoCategory(target: CategoryNode, refs: DragRef[], external: vscode.Uri[]): Promise<void> {
      const { category } = target;
      const hasLessons = refs.some((r) => r.kind === "lesson");
      if (hasLessons && category.contents) {
         await this.dropLessons(target, category.contents, refs, []);
      }
      if (category.contents) {
         await this.dropFolders(target, category.contents, refs);
      }
      const hasCards = refs.some((r) => r.kind === "card");
      if (hasCards || external.length) {
         await this.dropOnCategory(category, refs, external);
      }
   }

   private async reorderCategories(target: Node, refs: CategoryRef[]): Promise<void> {
      const targetCategory = this.categoryAt(target);
      if (!targetCategory) {
         return;
      }
      const moving = refs
         .map((r) => this.findCategory(r.json, r.name))
         .filter((c): c is Category => !!c && c.jsonUri.fsPath === targetCategory.jsonUri.fsPath);
      if (!moving.length) {
         return;
      }
      const siblings = this.categories.filter((c) => c.jsonUri.fsPath === targetCategory.jsonUri.fsPath);
      const ordered = insertAround(siblings, moving, targetCategory, (c) => c.name.toLowerCase());
      await writeCategoryOrder(targetCategory.jsonUri, ordered.map((c) => c.name));
   }

   private categoryAt(node: Node): Category | undefined {
      switch (node.kind) {
         case "category":
            return node.category;
         case "card":
            return this.categoryOfCard(node.card);
         case "folder":
            return this.categoryOfCard(node.folder.card);
         case "lesson":
            return this.categoryOfCard(node.lesson.card);
         case "day":
            return undefined;
      }
   }

   private categoryOfCard(card: Card): Category | undefined {
      const name = card.meta.category?.trim().toLowerCase();
      return name ? this.categories.find((c) => c.name.toLowerCase() === name) : undefined;
   }

   private findCategory(json: string, name: string): Category | undefined {
      const wanted = name.trim().toLowerCase();
      return this.categories.find((c) => c.jsonUri.fsPath === json && c.name.toLowerCase() === wanted);
   }

   private async dropOnCategory(category: Category, refs: DragRef[], external: vscode.Uri[]): Promise<void> {
      const moving: Card[] = [];
      for (const ref of refs) {
         if (ref.kind === "card") {
            const card = this.findCard(ref.json, ref.key);
            if (card) {
               moving.push(card);
            }
         }
      }

      const jsonUri = moving[0]?.jsonUri ?? category.jsonUri;
      const folder = path.dirname(jsonUri.fsPath);
      const newKeys = external
         .filter((uri) => !isLibraryFile(uri.fsPath))
         .map((uri) => this.findCardByUri(uri)?.key ?? toRelative(folder, uri.fsPath));
      const movingKeys = new Set([...moving.map((c) => c.key), ...newKeys]);
      const staying = category.cards.filter((c) => c.jsonUri.fsPath === jsonUri.fsPath && !movingKeys.has(c.key));
      const ordered = [...staying.map((c) => c.key), ...moving.map((c) => c.key), ...newKeys];
      await writeCardOrder(jsonUri, category.name, ordered);
   }

   private async reorderCards(target: Card, refs: CardRef[]): Promise<void> {
      const moving = refs
         .map((r) => this.findCard(r.json, r.key))
         .filter((c): c is Card => !!c && c.jsonUri.fsPath === target.jsonUri.fsPath);
      if (!moving.length) {
         return;
      }
      const categoryName = target.meta.category?.trim();
      const siblings = (categoryName
         ? this.categories.find((c) => c.name.toLowerCase() === categoryName.toLowerCase())?.cards ?? []
         : this.uncategorized
      ).filter((c) => c.jsonUri.fsPath === target.jsonUri.fsPath);
      const ordered = insertAround(siblings, moving, target, (c) => c.key);
      await writeCardOrder(target.jsonUri, categoryName, ordered.map((c) => c.key));
   }

   private async dropLessons(target: Node, card: Card, refs: DragRef[], external: vscode.Uri[]): Promise<void> {
      const folder = path.dirname(card.jsonUri.fsPath);
      const dropped: MovingLesson[] = [];

      for (const ref of refs) {
         if (ref.kind !== "lesson") {
            continue;
         }
         const lesson = this.findLesson(ref);
         if (!lesson) {
            continue;
         }
         if (lesson.card.jsonUri.fsPath !== card.jsonUri.fsPath) {
            vscode.window.showWarningMessage(`${ref.name} lives in a different ${LIBRARY_FILE}. Move it by hand.`);
            continue;
         }
         const sameCard = lesson.card.key === card.key;
         dropped.push({ name: lesson.meta.name, uri: lesson.uri, folderPath: sameCard ? lesson.folderPath : undefined });
      }
      for (const uri of external) {
         if (isLibraryFile(uri.fsPath) || uri.fsPath.toLowerCase() === card.uri.fsPath.toLowerCase()) {
            continue;
         }
         const known = this.findLessonByUri(uri);
         const sameCard = known !== undefined && known.card === card;
         dropped.push({ name: known?.meta.name ?? toRelative(folder, uri.fsPath), uri, folderPath: sameCard ? known.folderPath : undefined });
      }

      const destination = destinationOf(target, card);
      const isResident = (m: MovingLesson): boolean => residentFolder(card, m.uri)?.path === destination.path;
      const blocked = destination.physical ? dropped.filter((m) => m.folderPath !== destination.path && !isResident(m)) : [];
      if (blocked.length) {
         const names = blocked.map((m) => path.basename(m.name)).join(", ");
         vscode.window.showWarningMessage(
            `${destination.label} is a folder on disk, so its items are the files inside it. Move ${names} there in the Explorer instead.`,
         );
      }
      const moving = dropped.filter((m) => !blocked.includes(m));
      if (!moving.length) {
         return;
      }

      const movingPaths = new Set(moving.map((m) => m.uri.fsPath.toLowerCase()));
      const remaining = card.lessons.filter((l) => !movingPaths.has(l.uri.fsPath.toLowerCase()));
      let index = remaining.length;
      if (target.kind === "lesson" && !movingPaths.has(target.lesson.uri.fsPath.toLowerCase())) {
         index = remaining.indexOf(target.lesson);
         const targetIndex = card.lessons.indexOf(target.lesson);
         const fromAbove = card.lessons.some((l, i) => movingPaths.has(l.uri.fsPath.toLowerCase()) && i < targetIndex);
         if (fromAbove) {
            index += 1;
         }
      }
      const ordered = [
         ...remaining.slice(0, index).map((l) => l.meta.name),
         ...moving.map((m) => m.name),
         ...remaining.slice(index).map((l) => l.meta.name),
      ];
      const changingFolder = moving.filter((m) => m.folderPath !== destination.path);
      const folderValues: FolderValues = new Map();
      for (const m of changingFolder) {
         const virtualPath = destination.path || rootFolderValue(card, m.uri);
         folderValues.set(m.name, destination.physical ? "" : virtualPath);
      }
      await writeLessonOrder(card.jsonUri, card.key, ordered, folderValues);
   }

   private findCard(json: string, key: string): Card | undefined {
      return this.cards.find((c) => c.jsonUri.fsPath === json && c.key === key);
   }

   private findCardByUri(uri: vscode.Uri): Card | undefined {
      const target = uri.fsPath.toLowerCase();
      return this.cards.find((c) => c.uri.fsPath.toLowerCase() === target);
   }

   private findLesson(ref: LessonRef): Lesson | undefined {
      return this.findCard(ref.json, ref.cardKey)?.lessons.find((l) => l.meta.name === ref.name);
   }

   private findLessonByUri(uri: vscode.Uri): Lesson | undefined {
      const target = uri.fsPath.toLowerCase();
      for (const card of this.cards) {
         const hit = card.lessons.find((l) => l.uri.fsPath.toLowerCase() === target);
         if (hit) {
            return hit;
         }
      }
      return undefined;
   }
}

function contentsCard(jsonUri: vscode.Uri, key: string, meta: CardMeta): Card {
   const named = meta.category?.trim();
   const category = named ? named : contentsCategory(key);
   return {
      uri: jsonUri,
      name: category || "The library",
      exists: true,
      isFolder: false,
      day: dayKey(0),
      meta: category ? { ...meta, category } : meta,
      lessons: [],
      folders: [],
      jsonUri,
      key,
      categoryContents: true,
   };
}

function insertAround<T>(siblings: T[], moving: T[], target: T, idOf: (item: T) => string): T[] {
   const movingIds = new Set(moving.map(idOf));
   const remaining = siblings.filter((s) => !movingIds.has(idOf(s)));
   let index = remaining.length;
   if (!movingIds.has(idOf(target))) {
      index = remaining.indexOf(target);
      const targetIndex = siblings.indexOf(target);
      const fromAbove = siblings.some((s, i) => movingIds.has(idOf(s)) && i < targetIndex);
      if (fromAbove) {
         index += 1;
      }
   }
   return [...remaining.slice(0, index), ...moving, ...remaining.slice(index)];
}

async function externalUris(dataTransfer: vscode.DataTransfer): Promise<vscode.Uri[]> {
   const dropped = await parsers.uriList.fromTransfer(dataTransfer);
   return dropped.filter((uri) => !isLibraryFile(uri.fsPath));
}

async function filesOnly(uris: vscode.Uri[]): Promise<vscode.Uri[]> {
   const files: vscode.Uri[] = [];
   for (const uri of uris) {
      const directory = await isDirectory(uri);
      if (!directory) {
         files.push(uri);
      }
   }
   return files;
}

function cardOfTarget(target: Extract<Node, { kind: "card" | "folder" | "lesson" }>): Card {
   switch (target.kind) {
      case "card":
         return target.card;
      case "folder":
         return target.folder.card;
      case "lesson":
         return target.lesson.card;
   }
}

function destinationOf(target: Node, card: Card): Destination {
   if (target.kind === "folder") {
      return { path: target.folder.path, label: target.folder.name, physical: target.folder.physical };
   }
   if (target.kind === "lesson" && target.lesson.folderPath) {
      const folder = findFolder(card, target.lesson.folderPath);
      return { path: target.lesson.folderPath, label: folder?.name ?? target.lesson.folderPath, physical: folder?.physical === true };
   }
   return { path: "", label: card.name, physical: false };
}

function folderDescription(folder: LessonFolder): string {
   const count = lessonCount(folder);
   const state = folder.physical ? (folder.exists ? "on disk" : "missing") : "virtual";
   const lessons = `${count} item${count === 1 ? "" : "s"}`;
   return joinParts([lessons, state, folder.meta.description]);
}

function titleLabel(row: RowConfig, meta: RowMeta): string | undefined {
   return row.label === "title" && meta.title ? meta.title : undefined;
}

function labelPart(row: RowConfig, meta: RowMeta): RowPart {
   return titleLabel(row, meta) === undefined ? "fileName" : "title";
}

function inheritedRow(setting: RowSetting | undefined): RowSetting | undefined {
   return appliesToChildren(setting) ? setting : undefined;
}

function ownRow(setting: RowSetting | undefined): RowSetting | undefined {
   return appliesToSelf(setting) ? setting : undefined;
}

function categoryDescription(category: Category, row: RowConfig): string {
   const values = row.parts.map((part) => categoryPartValue(category, part, row));
   return joinParts(values);
}

function categoryPartValue(category: Category, part: RowPart, row: RowConfig): string | undefined {
   switch (part) {
      case "description":
         return category.meta.description;
      case "date":
         return category.meta.date === undefined ? undefined : formatDay(category.meta.date, row.date);
      case "fileName":
      case "title":
      case "tags":
         return undefined;
   }
}

function cardPartValue(card: Card, part: RowPart, row: RowConfig): string | undefined {
   switch (part) {
      case "fileName":
         return card.name;
      case "title":
         return card.meta.title;
      case "description":
         return card.meta.description;
      case "date":
         return formatDay(card.day, row.date);
      case "tags":
         return undefined;
   }
}

function lessonPartValue(lesson: Lesson, part: RowPart, row: RowConfig, showDate: boolean): string | undefined {
   switch (part) {
      case "fileName":
         return path.basename(lesson.uri.fsPath);
      case "title":
         return lesson.meta.title;
      case "description":
         return lesson.meta.description;
      case "date":
         return showDate ? formatDay(lesson.day, row.date) : undefined;
      case "tags":
         return lesson.meta.tags?.join(", ");
   }
}

function joinParts(parts: (string | undefined)[]): string {
   return parts.filter((s): s is string => !!s).join(" · ");
}
