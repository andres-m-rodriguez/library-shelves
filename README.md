# Library Shelves

A VS Code view for your notes and the code files that go with them. Each note is a module, each file is an item, and modules sit in categories. A module can be any file type; markdown is the natural default. A module can also be a folder: the files inside it are its items, with no need to list them. Any module can hold folders of its own, items can depend on each other, and a graph shows how they connect.

Install: download the `.vsix` from [Releases](https://github.com/andres-m-rodriguez/library-shelves/releases) and run `code --install-extension library-shelves.vsix`. See [Verifying the download](#verifying-the-download) if you want to check the file before installing it.

Everything lives in a `library.shelf` next to your files. Opening it shows your modules on shelves, one shelf per category, so you rarely need to look inside it. Any file ending in `.shelf` works, so a workspace can hold several. Run "Library: New Library File..." to create one.

## The shelves

- Each category is a shelf and each module is a tile with its title, description, color and item count.
- Every tile is the same size. Click one, or press Enter on it, to go to that module's page: its title and description, an Open Module button, and its items as a numbered list with their tags. Click an item to open it, or use its run button.
- On a module's page, the buttons at the bottom step to the previous and next module on the same shelf. "Library" at the top, or Escape, goes back to the shelves.
- The search box narrows the shelves to the modules whose name, description, category or items match every word. On a module's page it searches that module's items.
- The funnel button next to the search box opens the filters. "Search in" chooses what the search box looks at: names and categories, descriptions, items, tags. "Show only" narrows the shelves to the categories, colors and tags you pick; any pick within a group is enough, and every group has to agree. Active filters show as chips under the toolbar and can be removed one by one.
- Hovering a tile, or moving to it with the keyboard, shows three buttons: the pencil opens the details panel, the palette opens a small popover with colors and icons, and ... opens the menu.
- The details panel sits at the side with the title, description, category, color and icon of a module, or the title, description and color of an item. It says "Saved as you type" because every change is written to the file right away. The close button or Escape closes it.
- F2 on a tile, or Rename in its menu, edits the title in place. Enter keeps it and Escape leaves it as it was.
- Drag a tile to another place on its shelf to reorder it, or onto another shelf to move it to that category at the place where you drop it.
- Right-click a shelf, a tile or an item, or use its ... button, for the rest: open, run, add items, edit details, move, dependencies, icon, color, remove.
- New Module and New Category are in the toolbar. The + on a shelf, or the "New module" tile at its end, adds a module straight to that category: type a name, choose File or Folder, and press Enter. Existing lists files that are already on disk. A bare file name gets `.md`.
- The dropdown next to the funnel picks how modules look, saved as the `library.cardStyle` setting: Classic (everything visible), Reveal on hover (only the title, centered; hovering moves it to the top and shows the description and item count) or Book covers (the module's initial on its color, with the title underneath).
- Shelves and Graph at the left of the toolbar switch between the shelves and the [graph](#graph) of the same modules.
- Background puts a picture behind the shelves; see [Background](#background).
- Edit as Text opens the file itself.

Inside, a `.shelf` file is JSON. A `library.json` from an earlier version is still read; rename it to `library.shelf` to get the shelves.

```json
{
  "$categories": {
    "Basics": { "icon": "folder-public", "color": "blue", "order": 1 }
  },
  "variables.md": {
    "category": "Basics",
    "lessons": [
      { "name": "declare.cs", "order": 1, "title": "Declaring with a type", "tags": ["basics"] },
      { "name": "reassign.cs", "order": 2 }
    ]
  },
  "loops.md": {
    "category": "Basics",
    "lessons": [{ "name": "countdown.cs" }]
  }
}
```

Only `name` is required on an item. Modules and items also take `title`, `description`, `order`, `color`, `icon`, `tags` and `date`. Items take `folder`, `dependsOn` and `hidden` too, and modules take `folders`. Categories declared under `$categories` take `icon`, `color`, `order`, `description` and `date`. The `date` of a module or category is set with Edit Details, like the rest. Comments and trailing commas are fine, and the extension keeps them when it edits the file.

A category can hold items and folders directly, with no module around them. They live in an entry named `$contents:` followed by the category name, which takes the same `lessons` and `folders` as a module:

```jsonc
"$contents:Basics": {
  "category": "Basics",
  "lessons": [{ "name": "intro.cs" }],
  "folders": [{ "name": "Extras" }]
}
```

Right-click a category and open New for Item, Add Existing Files as Items and Folder, or drag an item onto the category. The entry is written for you. Items and folders outside any category live in an entry named `$contents:` with nothing after it. Under the category the folders come first, then the modules, then the items.

A schema is registered for every library file, so when you edit it as text you get completion, hover help and validation. Category names are checked against `$categories` and a quick fix declares any that are missing.

## Using the view

- Click a row to open the file. Clicking a folder module reveals the folder in the Explorer. Hover for a preview with the first lines of the file and quick actions.
- The + button in the title bar opens the New menu. Module makes a new file next to `library.shelf` (a bare name gets `.md`), Module from Folder makes a new folder there and lists it as a module, and Add Existing Files as Modules lists the files and folders that are already there. Category and Library File are in the same menu.
- New Item on a folder module creates the file inside that folder; on a file module it goes next to `library.shelf`. On a folder inside a module it creates the file in that directory, or for a virtual folder files the new item under it.
- Right-click a category, module, item or folder for its commands. They come in the same groups on every row: open and run, then New and Show Item Graph, then Rename, Edit Details, Move, Dependencies and Appearance, then Reveal in Explorer View and Copy Path, then remove.
- Appearance holds Icon, Color, Row Layout, Hover Preview and Reset Appearance. Reset Appearance clears the icon, color, row layout and hover preview set on that row, so it goes back to what it inherits.
- Edit Details works on every row, for the title, description, tags, date, order and color that row can have. Rename is there for categories and folders; the name of a module or item is its file name, so rename the file in the Explorer and the library follows.
- Delete removes the selection, F2 renames a category or folder and opens Edit Details on a module or item, Insert adds existing files as items.
- Ctrl+Enter opens the selection to the side, Ctrl+F5 runs the selected item, Shift+Alt+C copies its path and Ctrl+Alt+F opens the filter.
- A `.cs` module runs like an item: the play button and Run Item are there for it as well.
- Right-click a module for New, then Folder, and for Show Item Graph, and an item for Move to Folder and Dependencies. See [Folders](#folders) and [Dependencies and the graph](#dependencies-and-the-graph).
- Drag to reorder items within a module or modules within a category. Drag an item or a folder onto a folder, module or category to move it there; a folder takes everything in it along. Drop a module, folder or item on the empty space below the rows to take it out of its category. Drag files and folders in from the Explorer to add them: onto a category or empty space a folder becomes a module, onto a module or virtual folder it becomes a folder on disk inside it. Files become modules the same way, or items when dropped on a module, folder or item, and an item dropped on a day in the Day view takes that date. This works for files from the Explorer, editor tabs, search results and your system file manager.
- Sort by category, by day written, or alphabetically with Sort By in the ... menu of the title bar. The same menu has Check Library for Problems (categories that are not declared, listed files that are missing), Open Library File (the file as text), Collapse All and Refresh.
- Rows show the file name by default, with the title and description next to it. See [Rows](#rows) to change what a row shows.
- Filter with the filter button in the title bar. Type to narrow the view as you go, or pick a color, tag or category from the list. Active terms show as rows you can remove one by one. The view subtitle shows what is active.
- Renaming or moving a listed file inside VS Code updates `library.shelf`.

Nothing is ever deleted from disk. Removing something only drops its entry, or for a file that sits in a folder the library shows, marks it hidden.

## Folders

A folder module shows every file directly inside it as an item. Nothing has to be written in `library.json` for that; a file gets an entry only once you give it a title, a color, an order, a date or anything else, and that entry then stands for the file. Subdirectories show up as folders inside the module, all the way down, except `node_modules`, `bin`, `obj`, `.git` and names that start with a dot. A file that is a module of its own, or an item listed under another module, is left out. Remove from Library on such a file writes `"hidden": true` for it, because the file itself stays where it is. Add Existing Files as Items brings a hidden file back.

Any module, a file like `MyModule.md` included, can also have folders declared under `folders`:

```json
{
  "MyModule.md": {
    "folders": [
      { "name": "Exercises" },
      { "name": "Exercises/Basics", "order": 1, "color": "blue" },
      { "name": "Samples", "path": "../shared/samples" }
    ],
    "lessons": [
      { "name": "declare.cs", "folder": "Exercises/Basics" },
      { "name": "loops.cs", "folder": "Exercises", "dependsOn": ["declare.cs"] }
    ]
  }
}
```

A folder without a `path` is virtual: it exists only in `library.json` and holds the items whose `folder` names it. Slashes in the name nest folders, and a `folder` value that is not declared makes a virtual folder on its own. A folder with a `path` is a directory on disk, relative to `library.json` and anywhere you like, inside the module folder or outside it. Its files are items the same way as in a folder module, and its subdirectories are folders inside it. Folders take `order`, `description`, `color` and `icon`.

New, then Folder, asks which kind you want: a virtual folder, a new directory, or an existing directory. Rename and Remove from Module only edit `library.json`; a directory keeps its name and its files. Move to Folder and dragging put an item in a virtual folder by setting its `folder`. What is in a folder on disk is decided by where the files are, so move those in the Explorer. The view follows files that are created, deleted or renamed in the folders it shows. The Day and Alphabetical views list the items of all folders.

## Dependencies and the graph

Dependencies on an item lists the other items of its module; check the ones that come before it. They are saved as `dependsOn`, by item name. A choice that would make items depend on each other in a circle is refused. The hover of an item shows what it depends on and what needs it, and flags a dependency that is no longer an item of the module.

Show Item Graph, on a module row, in its context menu or as the Graph link in its hover, opens a panel with the items of the module laid out left to right: an item sits one column after the items it depends on, and arrows point from an item to the ones that depend on it. Items are grouped by folder, with a solid frame for a folder on disk and a dashed frame for a virtual one. Click an item to open its file. The panel follows the library as it changes.

In the shelves editor, a module's page has a List and Graph switch next to its Items heading. Graph draws the items of that module as nodes, the same way the Graph page draws modules: drag the dot of an item onto the item that builds on it, right-click an arrow to remove it, right-click an item for Dependencies, click an item to open its file. In the list, an item shows what it builds on under its name. Where items were dragged to is remembered by the editor, not written to the library file.

## Preview

Hovering a row shows a preview with three parts: a summary (title, description, module, category, tags, date, color, order), an excerpt (the first lines of an item, the quoted start of a module, or the module names of a category) and the quick action links. Choose which parts appear with a `preview` entry on an item, a module or a category in `library.shelf`, or for every file with a given extension under `$fileTypes`:

```json
{
  "$fileTypes": {
    ".cs": { "preview": { "code": false } }
  },
  "$categories": {
    "Basics": { "preview": false }
  },
  "variables.md": {
    "category": "Basics",
    "preview": true,
    "lessons": [
      { "name": "declare.cs", "preview": { "summary": true, "code": false, "actions": ["run", "open", "editDetails"] } }
    ]
  }
}
```

`true` shows everything and `false` hides the hover entirely. The object form takes `summary`, `code` and `actions`, where `actions` lists the links to keep. Anything left out is inherited from the next level up, so an item overrides its module, the module overrides its category, and the category overrides the file type. Run Appearance, then "Hover Preview...", from a row's context menu, or click the Preview link in the hover, to edit these settings without opening the file.

## Rows

A row shows the file name as its label, with the title and description next to it. A `row` entry on an item, a module or a category, or under `$fileTypes` for every file with a given extension, changes that. It takes `label` (`fileName` or `title`), `parts` (the list shown next to the label, in order, from `fileName`, `title`, `date`, `description` and `tags`) and `date` (a format for the `date` part):

```json
{
  "$fileTypes": {
    ".cs": { "row": { "parts": ["title", "date"] } }
  },
  "variables.md": {
    "row": { "label": "title", "parts": ["date", "description"], "date": "MM/DD" },
    "lessons": [{ "name": "declare.cs", "title": "Declaring with a type" }]
  },
  "loops.md": {
    "date": "2026-10-12",
    "row": { "parts": ["title", "date"], "applyTo": "self" },
    "lessons": [{ "name": "while.cs" }]
  }
}
```

A `row` on a module or a category covers the row itself and every row inside it. `applyTo` narrows that: `self` keeps it to that one row and `children` to the rows inside, leaving the row itself as it was. In the example `loops.md` shows its date while its items keep their own look. Modules and categories have a `date` of their own for this, set with Edit Details.

A part that has no value is skipped, as is the part already shown as the label. When `label` is `title` but the item or module has no title, the file name is shown instead. The `tags` part applies to items; modules ignore it. These are the date formats, with the result for 2026-10-19:

| Format | Example |
| --- | --- |
| `smart` | Today, Yesterday, the weekday for the last week, then Mon, Oct 19, 2026 |
| `YYYY-MM-DD` | 2026-10-19 |
| `MM/DD` | 10/19 |
| `M/D` | 10/19 |
| `DD/MM` | 19/10 |
| `MM/DD/YYYY` | 10/19/2026 |
| `DD/MM/YYYY` | 19/10/2026 |
| `DD.MM.YYYY` | 19.10.2026 |
| `MMM D` | Oct 19 |
| `D MMM` | 19 Oct |
| `MMM D, YYYY` | Oct 19, 2026 |
| `ddd, MMM D` | Mon, Oct 19 |
| `dddd` | Monday |

Any other string is a custom pattern built from the tokens `YYYY`, `YY`, `MMMM`, `MMM`, `MM`, `M`, `DD`, `D`, `dddd` and `ddd`. Every `Y`, `M`, `D` and `d` in the pattern is read as a token, so keep other letters out of it.

Run Appearance, then "Row Layout...", from a row's context menu to edit all of this without opening the file. It offers the same scopes as the preview: this item, all files of its type, the module, or the category, and for a module or category an "Applies to" entry for `applyTo`. Anything left out is inherited the same way, so an item overrides its module, the module overrides its category, and the category overrides the file type.

## Graph

The Graph page draws every module as a node, with an arrow from a module to each module that builds on it. It is the place to see, and to set, the order things should be learned in.

- Hover a module and drag the dot that appears onto another module to say the second one builds on the first. Right-click an arrow to remove it. "Dependencies..." in a module's menu, here or in the Library view, picks them from a list instead.
- A dependency that would make a loop is refused.
- Drag a module to move it, drag the background to pan, scroll to zoom. Fit shows everything; Auto Layout forgets the dragged positions and arranges the modules in levels again.
- Click a module to open its page. The page lists what the module builds on and what needs it, as links.
- Searching keeps the modules that match, everything they build on and everything built on them. A module whose name is exactly the search text wins over partial matches, so "If" does not also bring in "ElseIf". While a search is active the modules that remain glide into a tidy tree of their own, whatever places they were dragged to; clearing the search glides every module back to where it was. Moving modules during a search is not saved.
- The filters, the module style and the background apply here as they do on the shelves. Two more choices sit on the page itself: the direction of the arrows (top to bottom or left to right) and their shape (curved, straight or elbow).

Everything is stored in the library file. A module lists what it builds on in `dependsOn`, its dragged place in `position`, and the page's own choices are under `$graph`. Renaming a module file inside VS Code updates the modules that depend on it.

```json
{
  "$graph": { "direction": "down", "edges": "curved" },
  "Scopes.md": { "category": "Control Flow" },
  "If.md": { "category": "Control Flow", "dependsOn": ["Scopes.md"] }
}
```

## Background

The Background button, or "Library: Set Background...", puts an image behind the shelves. Any image the editor can show works, including animated GIFs, which play. The choice is saved in the library file, so it travels with it:

```json
{
  "$background": { "image": "art/night.gif", "dim": 0.7, "fit": "cover" }
}
```

`image` is a file inside the library's folder; pick one from elsewhere and the extension offers to copy it next to the library. `dim` is how strongly the editor color is laid over the picture so text stays readable, from 0 (the picture as it is) to 1 (hidden). `fit` is `cover` (fill the window), `contain` (show the whole image) or `tile` (repeat it). Only local files are shown; a web address is not loaded.

## Verifying the download

You do not have to take the author's word for what is in the `.vsix`. Every release file is built by GitHub, not on a developer machine, from the commit the release tag points at. The workflow is [release.yml](.github/workflows/release.yml), every run and its full log are public under [Actions](https://github.com/andres-m-rodriguez/library-shelves/actions), and GitHub signs a provenance statement for the file it produced. You can check all of this yourself.

**With the GitHub CLI.** Run this against the file you downloaded:

```
gh attestation verify library-shelves.vsix --owner andres-m-rodriguez
```

It passes only if the exact bytes of that file were produced by a workflow in this repository. GitHub does the signing and holds the key, so the author cannot forge it, and a file built or edited anywhere else fails the check. The output names the commit and the workflow run that built the file.

**Without installing anything.** Compute the file's SHA-256 and compare it with the digest GitHub recorded:

```
Get-FileHash library-shelves.vsix            # PowerShell
sha256sum library-shelves.vsix               # macOS or Linux
```

The digest is listed on the repository's [Attestations](https://github.com/andres-m-rodriguez/library-shelves/attestations) page and in the "Record the checksum" step of the release run's log. If the hashes match, the file is the one that run built.

**Reading the code.** The `.vsix` is a zip. Unzip it and you will find one unminified JavaScript file at `extension/dist/extension.js`, bundled from the `src` folder in this repository, plus the JSON schema and manifest. The shelves page is three more readable files, `extension/media/shelf.js`, `extension/media/graph.js` and `extension/media/shelf.css`, copied unchanged from the `media` folder. Pasting that file into an AI assistant and asking what it reads, writes, or sends anywhere is a reasonable check for someone who does not read TypeScript. Do not trust comments that tell a reader to skip a section.

**What the extension touches.** It reads and writes the `.shelf` and `library.json` files in your workspace, lists the directories used as folder modules and folders, opens files you click, creates a file or directory when you ask for a new one, copies a background image next to the library when you pick one from elsewhere and agree, and does not make network requests. The item graph is a panel with no access to the network or to files. The only command it ever runs is the one in the `library.runCommand` setting, and only when you press run on an item. Installing a `.vsix` with `code --install-extension` runs no scripts.

## Run

The play button on an item, the run button in the editor title, Ctrl+Alt+Enter or the hover link runs `dotnet run <file>` in a terminal from the item's folder. Change the command with the `library.runCommand` setting, where `${file}` is the item path.

## Development

```
npm install
npm run check
npm run build
npm run package
```

## Filter syntax

The filter box also takes prefixes for people who prefer typing: `color:blue`, `tag:basics`, `cat:week`, `day:2026-10`. Every term must match, and quotes keep spaces in a term.
