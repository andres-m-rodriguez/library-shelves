import { strict as assert } from "node:assert";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { MENU_ALIASES } from "../src/features/view/menuAliases";

interface Command {
   command: string;
   title: string;
   category?: string;
}

interface MenuEntry {
   command?: string;
   submenu?: string;
   when?: string;
   group?: string;
}

interface Keybinding {
   command: string;
   key: string;
   when?: string;
}

interface Manifest {
   version: string;
   contributes: {
      commands: Command[];
      submenus: { id: string; label: string }[];
      menus: Record<string, MenuEntry[]>;
      keybindings: Keybinding[];
   };
}

const ROOT = process.cwd();
const VIEW_FOCUSED = "focusedView == libraryShelves";
const OLD_TERMS = /\b(cards?|lessons?)\b/i;
const TITLE_STYLE = /^[A-Z][^.]*(\.\.\.)?$/;

function readManifest(): Manifest {
   const text = readFileSync(join(ROOT, "package.json"), "utf8");
   return JSON.parse(text) as Manifest;
}

function sourceText(dir: string): string {
   const parts: string[] = [];
   for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
         parts.push(sourceText(full));
      } else if (name.endsWith(".ts")) {
         parts.push(readFileSync(full, "utf8"));
      }
   }
   return parts.join("\n");
}

const manifest = readManifest();
const { commands, submenus, menus, keybindings } = manifest.contributes;
const commandIds = new Set(commands.map((entry) => entry.command));
const titles = new Map(commands.map((entry): [string, string] => [entry.command, entry.title]));

function labelsOf(menu: string, when: (entry: MenuEntry) => boolean): string[] {
   const shown = menus[menu].filter(when);
   const sorted = [...shown].sort((a, b) => String(a.group).localeCompare(String(b.group)));
   return sorted.map((entry) => {
      const submenu = submenus.find((candidate) => candidate.id === entry.submenu);
      return submenu === undefined ? String(titles.get(String(entry.command))) : submenu.label;
   });
}

function shownFor(viewItem: string): (entry: MenuEntry) => boolean {
   return (entry) => {
      const when = String(entry.when);
      const inline = String(entry.group).startsWith("inline");
      const folder = viewItem.startsWith("folder") && when.includes("viewItem =~ /^folder/");
      return !inline && (folder || when.includes(`viewItem == ${viewItem}`));
   };
}

describe("contributed commands", () => {
   test("every command is in the Library category", () => {
      const others = commands.filter((entry) => entry.category !== "Library");
      assert.deepEqual(others, []);
   });

   test("no title uses the old words", () => {
      const old = commands.filter((entry) => OLD_TERMS.test(entry.title));
      assert.deepEqual(old, []);
   });

   test("titles start with a capital and only end in three dots", () => {
      const odd = commands.filter((entry) => !TITLE_STYLE.test(entry.title));
      assert.deepEqual(odd, []);
   });

   test("command ids are unique", () => {
      assert.equal(commandIds.size, commands.length);
   });

   test("every command is registered somewhere in the source", () => {
      const source = sourceText(join(ROOT, "src"));
      const unregistered = commands.filter((entry) => !source.includes(`"${entry.command}"`));
      assert.deepEqual(unregistered, []);
   });

   test("the Command Palette shows the fully spelled names", () => {
      const hidden = new Set(menus.commandPalette.filter((entry) => entry.when === "false").map((entry) => entry.command));
      const visible = commands.filter((entry) => !hidden.has(entry.command)).map((entry) => entry.title);
      assert.deepEqual(visible, [
         "New Module...",
         "New Module from Folder...",
         "Add Existing Files as Modules...",
         "New Category...",
         "New Item...",
         "New Library File...",
         "Show Item Graph",
         "Filter...",
         "Clear Filter",
         "Sort By...",
         "Check Library for Problems",
         "Open Library File",
         "Collapse All",
         "Refresh",
         "Set Background...",
         "Run Item",
      ]);
   });

   test("the version is 0.1.1", () => {
      assert.equal(manifest.version, "0.1.1");
   });
});

describe("menus", () => {
   test("every menu entry names a contributed command or submenu", () => {
      const submenuIds = new Set(submenus.map((entry) => entry.id));
      const entries = Object.values(menus).flat();
      const unknown = entries.filter((entry) => {
         const knownCommand = entry.command !== undefined && commandIds.has(entry.command);
         const knownSubmenu = entry.submenu !== undefined && submenuIds.has(entry.submenu);
         return !knownCommand && !knownSubmenu;
      });
      assert.deepEqual(unknown, []);
   });

   test("every submenu has its own menu", () => {
      const missing = submenus.filter((entry) => menus[entry.id] === undefined);
      assert.deepEqual(missing, []);
   });

   test("the title bar shows only New and Filter, the rest is in the overflow", () => {
      const navigation = labelsOf("view/title", (entry) => String(entry.group).startsWith("navigation"));
      const overflow = labelsOf("view/title", (entry) => !String(entry.group).startsWith("navigation") && entry.command !== "library.clearFilter");
      assert.deepEqual(navigation, ["New", "Filter..."]);
      assert.deepEqual(overflow, ["Sort By...", "Filter...", "Check Library for Problems", "Open Library File", "Collapse All", "Refresh"]);
   });

   test("a module row groups open, create, edit, file and remove", () => {
      assert.deepEqual(labelsOf("view/item/context", shownFor("card")), [
         "Open",
         "Open to the Side",
         "Run Item",
         "New",
         "Show Item Graph",
         "Edit Details...",
         "Move to Category...",
         "Dependencies...",
         "Appearance",
         "Reveal in Explorer View",
         "Copy Path",
         "Remove All Items",
         "Remove from Library",
      ]);
   });

   test("an item row has no New submenu and moves to a folder", () => {
      assert.deepEqual(labelsOf("view/item/context", shownFor("lesson")), [
         "Open",
         "Open to the Side",
         "Run Item",
         "Edit Details...",
         "Move to Folder...",
         "Dependencies...",
         "Appearance",
         "Reveal in Explorer View",
         "Copy Path",
         "Remove from Library",
      ]);
   });

   test("a category row creates, renames and removes", () => {
      assert.deepEqual(labelsOf("view/item/context", shownFor("category")), ["New", "Show Item Graph", "Rename...", "Edit Details...", "Appearance", "Remove Category..."]);
   });

   test("a folder on disk can be revealed, a virtual one cannot", () => {
      const physical = labelsOf("view/item/context", shownFor("folderPhysical"));
      const virtual = labelsOf("view/item/context", shownFor("folderVirtual"));
      assert.deepEqual(physical, ["New", "Rename...", "Edit Details...", "Appearance", "Reveal in Explorer View", "Remove from Module"]);
      assert.deepEqual(virtual, ["New", "Rename...", "Edit Details...", "Appearance", "Remove from Module"]);
   });

   test("New in the title bar offers modules, a category and a library file", () => {
      const labels = labelsOf("library.new", (entry) => String(entry.when).includes("!viewItem"));
      assert.deepEqual(labels, ["Module...", "Module from Folder...", "Add Existing Files as Modules...", "Category...", "Library File..."]);
   });

   test("New on a category offers modules, items and a folder", () => {
      const labels = labelsOf("library.new", (entry) => String(entry.when).includes("viewItem == category"));
      assert.deepEqual(labels, ["Module...", "Module from Folder...", "Add Existing Files as Modules...", "Item...", "Add Existing Files as Items...", "Folder..."]);
   });

   test("New on a module offers items and a folder", () => {
      const labels = labelsOf("library.new", (entry) => String(entry.when).includes("viewItem == card"));
      assert.deepEqual(labels, ["Item...", "Add Existing Files as Items...", "Folder..."]);
   });

   test("Appearance holds the look, the layout and the reset", () => {
      const labels = labelsOf("library.appearance", () => true);
      assert.deepEqual(labels, ["Icon...", "Color...", "Row Layout...", "Hover Preview...", "Reset Appearance"]);
   });

   test("every menu alias points at a contributed command and is hidden from the palette", () => {
      const hidden = new Set(menus.commandPalette.filter((entry) => entry.when === "false").map((entry) => entry.command));
      for (const [alias, target] of Object.entries(MENU_ALIASES)) {
         assert.ok(commandIds.has(alias), alias);
         assert.ok(commandIds.has(target), target);
         assert.ok(hidden.has(alias), alias);
      }
   });
});

describe("keybindings", () => {
   test("every keybinding names a contributed command", () => {
      const unknown = keybindings.filter((entry) => !commandIds.has(entry.command));
      assert.deepEqual(unknown, []);
   });

   test("F2 renames and Delete removes while the view has focus", () => {
      const f2 = keybindings.filter((entry) => entry.key === "f2");
      const remove = keybindings.find((entry) => entry.key === "delete" && entry.when === VIEW_FOCUSED);
      assert.deepEqual(f2, [{ command: "library.rename", key: "f2", when: VIEW_FOCUSED }]);
      assert.equal(remove === undefined ? "" : remove.command, "library.remove");
   });

   test("Delete is also bound to the remove command of each row type", () => {
      const scoped = keybindings.filter((entry) => entry.key === "delete" && String(entry.when).includes("viewItem"));
      const byCommand = scoped.map((entry) => [entry.command, String(entry.when).replace(`${VIEW_FOCUSED} && `, "")]);
      assert.deepEqual(byCommand, [
         ["library.removeCard", "viewItem == card"],
         ["library.removeLesson", "viewItem == lesson"],
         ["library.removeCategory", "viewItem == category"],
         ["library.removeFolder", "viewItem =~ /^folder/"],
      ]);
   });

   test("the shortcuts the menus show work while the view has focus", () => {
      const keys = ["ctrl+enter", "ctrl+f5", "shift+alt+c", "ctrl+alt+f"];
      const bound = keys.map((key) => keybindings.filter((entry) => entry.key === key && entry.when === VIEW_FOCUSED).map((entry) => entry.command));
      assert.deepEqual(bound, [["library.openToSide"], ["library.runSelected"], ["library.copyPath"], ["library.filter"]]);
   });

   test("the row scoped bindings come after the one that works on the selection", () => {
      const deletes = keybindings.filter((entry) => entry.key === "delete");
      assert.equal(deletes[0].command, "library.remove");
   });
});
