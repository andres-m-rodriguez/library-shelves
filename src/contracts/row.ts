export type RowLabel = "fileName" | "title";

export type RowPart = "fileName" | "title" | "date" | "description" | "tags";

export type RowReach = "all" | "self" | "children";

export interface RowSetting {
   label?: RowLabel;
   parts?: RowPart[];
   date?: string;
   applyTo?: RowReach;
}

export interface RowConfig {
   label: RowLabel;
   parts: RowPart[];
   date: string;
}
