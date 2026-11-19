import type * as vscode from "vscode";
import type { CardMeta, CategoryMeta, FolderMeta, LessonMeta } from "./library";

export interface Lesson {
   uri: vscode.Uri;
   exists: boolean;
   listed: boolean;
   discovered: boolean;
   folderPath: string;
   meta: LessonMeta;
   card: Card;
   day: string;
}

export interface LessonFolder {
   name: string;
   path: string;
   card: Card;
   meta: FolderMeta;
   declared: boolean;
   physical: boolean;
   exists: boolean;
   uri?: vscode.Uri;
   folders: LessonFolder[];
   lessons: Lesson[];
}

export interface Card {
   uri: vscode.Uri;
   name: string;
   exists: boolean;
   isFolder: boolean;
   day: string;
   meta: CardMeta;
   lessons: Lesson[];
   folders: LessonFolder[];
   jsonUri: vscode.Uri;
   key: string;
   categoryContents?: boolean;
}

export interface Category {
   name: string;
   cards: Card[];
   contents?: Card;
   meta: CategoryMeta;
   jsonUri: vscode.Uri;
}

export interface Day {
   key: string;
   lessons: Lesson[];
}

export type Node =
   | { kind: "category"; category: Category }
   | { kind: "day"; day: Day }
   | { kind: "card"; card: Card }
   | { kind: "folder"; folder: LessonFolder }
   | { kind: "lesson"; lesson: Lesson };

export type CategoryNode = Extract<Node, { kind: "category" }>;
export type DayNode = Extract<Node, { kind: "day" }>;
export type CardNode = Extract<Node, { kind: "card" }>;
export type FolderNode = Extract<Node, { kind: "folder" }>;
export type LessonNode = Extract<Node, { kind: "lesson" }>;

export type ViewMode = "category" | "day" | "alphabetical";
