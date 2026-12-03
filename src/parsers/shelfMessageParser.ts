import {
   CARD_STYLES,
   type CardPatch,
   type CardStyle,
   DETAIL_DESCRIPTION_MAX,
   DETAIL_TITLE_MAX,
   GRAPH_DIRECTIONS,
   GRAPH_EDGES,
   type LessonPatch,
   NEW_CARD_KINDS,
   type Point,
   SHELF_ACTIONS,
   SHELF_COLORS,
   SHELF_ICONS,
   type ShelfAction,
   type ShelfMessage,
   type ShelfRef,
} from "../contracts";

const KEY_MAX = 1024;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

export class ShelfMessageParser {
   parse(value: unknown): ShelfMessage | undefined {
      if (!isRecord(value)) {
         return undefined;
      }
      switch (value.type) {
         case "ready":
         case "newCard":
         case "newCategory":
         case "openText":
         case "background":
         case "resetLayout":
            return { type: value.type };
         case "cardStyle": {
            const style = this.cardStyle(value.style);
            return style ? { type: "cardStyle", style } : undefined;
         }
         case "link":
         case "unlink":
            return typeof value.prerequisite === "string" && typeof value.card === "string"
               ? { type: value.type, prerequisite: value.prerequisite, card: value.card }
               : undefined;
         case "lessonLink":
         case "lessonUnlink":
            return typeof value.card === "string" && typeof value.prerequisite === "string" && typeof value.lesson === "string"
               ? { type: value.type, card: value.card, prerequisite: value.prerequisite, lesson: value.lesson }
               : undefined;
         case "positions": {
            const positions = this.positions(value.positions);
            return positions ? { type: "positions", positions } : undefined;
         }
         case "graphDirection": {
            const direction = GRAPH_DIRECTIONS.find((known) => known === value.value);
            return direction ? { type: "graphDirection", value: direction } : undefined;
         }
         case "graphEdges": {
            const edges = GRAPH_EDGES.find((known) => known === value.value);
            return edges ? { type: "graphEdges", value: edges } : undefined;
         }
         case "cardDetails": {
            const patch = this.cardPatch(value.patch);
            return isKey(value.card) && patch ? { type: "cardDetails", card: value.card, patch } : undefined;
         }
         case "lessonDetails": {
            const patch = this.lessonPatch(value.patch);
            return isKey(value.card) && isKey(value.lesson) && patch ? { type: "lessonDetails", card: value.card, lesson: value.lesson, patch } : undefined;
         }
         case "createCard": {
            const kind = NEW_CARD_KINDS.find((known) => known === value.kind);
            return isText(value.category) && isText(value.name) && kind ? { type: "createCard", category: value.category, name: value.name, kind } : undefined;
         }
         case "addExisting":
            return isText(value.category) ? { type: "addExisting", category: value.category } : undefined;
         case "moveCard":
            return isKey(value.card) && isText(value.category) && isText(value.before)
               ? { type: "moveCard", card: value.card, category: value.category, before: value.before }
               : undefined;
         case "action": {
            const ref = this.parseRef(value.ref);
            return ref && this.isAction(value.action) ? { type: "action", action: value.action, ref } : undefined;
         }
         default:
            return undefined;
      }
   }

   parseRef(value: unknown): ShelfRef | undefined {
      if (!isRecord(value)) {
         return undefined;
      }
      if (value.kind === "category" && typeof value.name === "string") {
         return { kind: "category", name: value.name };
      }
      if (value.kind === "card" && typeof value.key === "string") {
         return { kind: "card", key: value.key };
      }
      if (value.kind === "lesson" && typeof value.cardKey === "string" && typeof value.name === "string") {
         return { kind: "lesson", cardKey: value.cardKey, name: value.name };
      }
      return undefined;
   }

   // Card key to the center of its node. Anything that is not a finite pair is dropped.
   positions(value: unknown): Record<string, Point> | undefined {
      if (!isRecord(value)) {
         return undefined;
      }
      const positions: Record<string, Point> = {};
      for (const [key, raw] of Object.entries(value)) {
         if (isRecord(raw) && typeof raw.x === "number" && typeof raw.y === "number" && Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
            positions[key] = { x: Math.round(raw.x), y: Math.round(raw.y) };
         }
      }
      return positions;
   }

   cardPatch(value: unknown): CardPatch | undefined {
      if (!isRecord(value)) {
         return undefined;
      }
      const patch: CardPatch = {};
      if ("title" in value) {
         const title = detailText(value.title, DETAIL_TITLE_MAX);
         if (title === undefined) {
            return undefined;
         }
         patch.title = title;
      }
      if ("description" in value) {
         const description = detailText(value.description, DETAIL_DESCRIPTION_MAX);
         if (description === undefined) {
            return undefined;
         }
         patch.description = description;
      }
      if ("category" in value) {
         const category = detailText(value.category, DETAIL_TITLE_MAX);
         if (category === undefined) {
            return undefined;
         }
         patch.category = category;
      }
      if ("color" in value) {
         const color = oneOf(SHELF_COLORS, value.color);
         if (color === undefined) {
            return undefined;
         }
         patch.color = color;
      }
      if ("icon" in value) {
         const icon = oneOf(SHELF_ICONS, value.icon);
         if (icon === undefined) {
            return undefined;
         }
         patch.icon = icon;
      }
      return Object.keys(patch).length ? patch : undefined;
   }

   lessonPatch(value: unknown): LessonPatch | undefined {
      if (!isRecord(value)) {
         return undefined;
      }
      const patch: LessonPatch = {};
      if ("title" in value) {
         const title = detailText(value.title, DETAIL_TITLE_MAX);
         if (title === undefined) {
            return undefined;
         }
         patch.title = title;
      }
      if ("description" in value) {
         const description = detailText(value.description, DETAIL_DESCRIPTION_MAX);
         if (description === undefined) {
            return undefined;
         }
         patch.description = description;
      }
      if ("color" in value) {
         const color = oneOf(SHELF_COLORS, value.color);
         if (color === undefined) {
            return undefined;
         }
         patch.color = color;
      }
      return Object.keys(patch).length ? patch : undefined;
   }

   cardStyle(value: unknown): CardStyle | undefined {
      return CARD_STYLES.find((known) => known === value);
   }

   private isAction(value: unknown): value is ShelfAction {
      return typeof value === "string" && (SHELF_ACTIONS as readonly string[]).includes(value);
   }
}

function isRecord(value: unknown): value is Record<string, unknown> {
   return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isKey(value: unknown): value is string {
   return typeof value === "string" && value !== "" && value.length <= KEY_MAX;
}

function isText(value: unknown): value is string {
   return typeof value === "string" && value.length <= KEY_MAX;
}

function detailText(value: unknown, max: number): string | undefined {
   if (typeof value !== "string") {
      return undefined;
   }
   const text = value.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim();
   return text.length <= max ? text : undefined;
}

function oneOf<T extends string>(known: readonly T[], value: unknown): T | "" | undefined {
   if (value === "") {
      return "";
   }
   return known.find((entry) => entry === value);
}
