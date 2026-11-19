# Library Shelves

A VS Code view for your notes and the code files that go with them. Each note is a card, each file is a lesson, and cards sit in categories. A card can be any file type; markdown is the natural default. A card can also be a folder: the files inside it are its lessons, with no need to list them. Any card can hold folders of its own, lessons can depend on each other, and a graph shows how they connect.

Install: download the `.vsix` from [Releases](https://github.com/andres-m-rodriguez/library-shelves/releases) and run `code --install-extension library-shelves.vsix`. See [Verifying the download](#verifying-the-download) if you want to check the file before installing it.

Everything lives in a `library.shelf` next to your files. Opening it shows your cards on shelves, one shelf per category, so you rarely need to look inside it. Any file ending in `.shelf` works, so a workspace can hold several. Run "Library: New Library" to create one.

## The shelves

- Each category is a shelf and each card is a tile with its title, description, color and lesson count.
- Every tile is the same size. Click one, or press Enter on it, to go to that card's page: its title and description, an Open Card button, and its lessons as a numbered list with their tags. Click a lesson to open it, or use its run button.
- On a card's page, the buttons at the bottom step to the previous and next card on the same shelf. "Library" at the top, or Escape, goes back to the shelves.
- The search box narrows the shelves to the cards whose name, description, category or lessons match every word. On a card's page it searches that card's lessons.
- The funnel button next to the search box opens the filters. "Search in" chooses what the search box looks at: names and categories, descriptions, lessons, tags. "Show only" narrows the shelves to the categories, colors and tags you pick; any pick within a group is enough, and every group has to agree. Active filters show as chips under the toolbar and can be removed one by one.
- Right-click a shelf, a tile or a lesson, or use its ... button, for the same commands the Library view has: add lessons, edit details, move, set icon or color, remove.
- New Card and New Category are in the toolbar. The + on a shelf adds a card straight to that category.
- The dropdown next to the funnel picks how cards look, saved as the `library.cardStyle` setting: Classic cards (everything visible), Reveal on hover (only the title, centered; hovering moves it to the top and shows the description and lesson count) or Book covers (the card's initial on its color, with the title underneath).
- Shelves and Graph at the left of the toolbar switch between the shelves and the [graph](#graph) of the same cards.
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

Only `name` is required on a lesson. Cards and lessons also take `title`, `description`, `order`, `color`, `icon`, `tags` and `date`. Lessons take `folder`, `dependsOn` and `hidden` too, and cards take `folders`. Categories declared under `$categories` take `icon`, `color`, `order`, `description` and `date`. The `date` of a card or category is set with Edit Details, like the rest. Comments and trailing commas are fine, and the extension keeps them when it edits the file.

A category can hold lessons and folders directly, with no card around them. They live in an entry named `$contents:` followed by the category name, which takes the same `lessons` and `folders` as a card:

```jsonc
"$contents:Basics": {
  "category": "Basics",
  "lessons": [{ "name": "intro.cs" }],
  "folders": [{ "name": "Extras" }]
}
```

Right-click a category for Add Lessons, New Lesson File and New Folder in Card, or drag a lesson onto the category. The entry is written for you. Under the category the folders come first, then the cards, then the lessons.

A schema is registered for every library file, so when you edit it as text you get completion, hover help and validation. Category names are checked against `$categories` and a quick fix declares any that are missing.

## Using the view

- Click a row to open the file. Clicking a folder card reveals the folder in the Explorer. Hover for a detail card with the first lines of the file and quick actions.
- The + button in the title bar adds a card: Create file makes a new file next to `library.shelf` (a bare name gets `.md`), Create folder makes a new folder there and lists it as a card, and Add existing lists the files and folders that are already there.
- New Lesson File on a folder card creates the file inside that folder; on a file card it goes next to `library.shelf`. On a folder inside a card it creates the file in that directory, or for a virtual folder files the new lesson under it.
- Right-click a category, card or lesson for its commands: add, rename, set icon or color, edit details, move, remove. Edit Details works on categories too, for their description, date, order and color. Delete removes the selection, F2 renames, Insert adds lessons.
- A `.cs` card runs like a lesson: the play button and Run Lesson are there for it as well.
- Right-click a card for New Folder in Card and Show Lesson Graph, and a lesson for Move to Folder and Set Dependencies. See [Folders](#folders) and [Dependencies and the graph](#dependencies-and-the-graph).
- Drag to reorder lessons within a card or cards within a category. Drag a lesson onto a folder to move it there. Drag onto a card or category to move. Drag files in from the Explorer to add them.
- Sort by category, by day written, or alphabetically with the list button in the title bar.
- Rows show the file name by default, with the title and description next to it. See [Rows](#rows) to change what a row shows.
- Filter with the search button. Type to narrow the view as you go, or pick a color, tag or category from the list. Active terms show as rows you can remove one by one. The view subtitle shows what is active.
- Renaming or moving a listed file inside VS Code updates `library.shelf`.

Nothing is ever deleted from disk. Removing something only drops its entry, or for a file that sits in a folder the library shows, marks it hidden.

## Folders

A folder card shows every file directly inside it as a lesson. Nothing has to be written in `library.json` for that; a file gets an entry only once you give it a title, a color, an order, a date or anything else, and that entry then stands for the file. Subdirectories show up as folders inside the card, all the way down, except `node_modules`, `bin`, `obj`, `.git` and names that start with a dot. A file that is a card of its own, or a lesson listed under another card, is left out. Remove Lesson on such a file writes `"hidden": true` for it, because the file itself stays where it is. Add Lessons brings a hidden file back.

Any card, a file like `MyCard.md` included, can also have folders declared under `folders`:

```json
{
  "MyCard.md": {
    "folders": [
      { "name": "Lessons" },
      { "name": "Lessons/Basics", "order": 1, "color": "blue" },
      { "name": "Samples", "path": "../shared/samples" }
    ],
    "lessons": [
      { "name": "declare.cs", "folder": "Lessons/Basics" },
      { "name": "loops.cs", "folder": "Lessons", "dependsOn": ["declare.cs"] }
    ]
  }
}
```

A folder without a `path` is virtual: it exists only in `library.json` and holds the lessons whose `folder` names it. Slashes in the name nest folders, and a `folder` value that is not declared makes a virtual folder on its own. A folder with a `path` is a directory on disk, relative to `library.json` and anywhere you like, inside the card folder or outside it. Its files are lessons the same way as in a folder card, and its subdirectories are folders inside it. Folders take `order`, `description`, `color` and `icon`.

New Folder in Card asks which kind you want: a virtual folder, a new directory, or an existing directory. Rename Folder and Remove Folder only edit `library.json`; a directory keeps its name and its files. Move to Folder and dragging put a lesson in a virtual folder by setting its `folder`. What is in a folder on disk is decided by where the files are, so move those in the Explorer. The view follows files that are created, deleted or renamed in the folders it shows. The Day and Alphabetical views list the lessons of all folders.

## Dependencies and the graph

Set Dependencies on a lesson lists the other lessons of its card; check the ones that come before it. They are saved as `dependsOn`, by lesson name. A choice that would make lessons depend on each other in a circle is refused. The hover of a lesson shows what it depends on and what needs it, and flags a dependency that is no longer a lesson of the card.

Show Lesson Graph, on a card row, in its context menu or as the Graph link in its hover, opens a panel with the lessons of the card laid out left to right: a lesson sits one column after the lessons it depends on, and arrows point from a lesson to the ones that depend on it. Lessons are grouped by folder, with a solid frame for a folder on disk and a dashed frame for a virtual one. Click a lesson to open its file. The panel follows the library as it changes.

In the shelves editor, a card's page has a List and Graph switch next to its Lessons heading. Graph draws the lessons of that card as nodes, the same way the Graph page draws cards: drag the dot of a lesson onto the lesson that builds on it, right-click an arrow to remove it, right-click a lesson for Set Dependencies, click a lesson to open its file. In the list, a lesson shows what it builds on under its name. Where lessons were dragged to is remembered by the editor, not written to the library file.

## Preview

Hovering a row shows a preview with three parts: a summary (title, description, card, category, tags, date, color, order), an excerpt (the first lines of a lesson, the quoted start of a card, or the card names of a category) and the quick action links. Choose which parts appear with a `preview` entry on a lesson, a card or a category in `library.shelf`, or for every file with a given extension under `$fileTypes`:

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

`true` shows everything and `false` hides the hover entirely. The object form takes `summary`, `code` and `actions`, where `actions` lists the links to keep. Anything left out is inherited from the next level up, so a lesson overrides its card, the card overrides its category, and the category overrides the file type. Run "Configure Preview..." from a row's context menu, or click the Preview link in the hover, to edit these settings without opening the file.

## Rows

A row shows the file name as its label, with the title and description next to it. A `row` entry on a lesson, a card or a category, or under `$fileTypes` for every file with a given extension, changes that. It takes `label` (`fileName` or `title`), `parts` (the list shown next to the label, in order, from `fileName`, `title`, `date`, `description` and `tags`) and `date` (a format for the `date` part):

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

A `row` on a card or a category covers the row itself and every row inside it. `applyTo` narrows that: `self` keeps it to that one row and `children` to the rows inside, leaving the row itself as it was. In the example `loops.md` shows its date while its lessons keep their own look. Cards and categories have a `date` of their own for this, set with Edit Details.

A part that has no value is skipped, as is the part already shown as the label. When `label` is `title` but the lesson or card has no title, the file name is shown instead. The `tags` part applies to lessons; cards ignore it. These are the date formats, with the result for 2026-10-19:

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

Run "Configure Row..." from a row's context menu to edit all of this without opening the file. It offers the same scopes as the preview: this lesson, all files of its type, the card, or the category, and for a card or category an "Applies to" entry for `applyTo`. Anything left out is inherited the same way, so a lesson overrides its card, the card overrides its category, and the category overrides the file type.

## Graph

The Graph page draws every card as a node, with an arrow from a card to each card that builds on it. It is the place to see, and to set, the order things should be learned in.

- Hover a card and drag the dot that appears onto another card to say the second one builds on the first. Right-click an arrow to remove it. "Set Dependencies..." in a card's menu, here or in the Library view, picks them from a list instead.
- A dependency that would make a loop is refused.
- Drag a card to move it, drag the background to pan, scroll to zoom. Fit shows everything; Auto Layout forgets the dragged positions and arranges the cards in levels again.
- Click a card to open its page. The page lists what the card builds on and what needs it, as links.
- Searching keeps the cards that match, everything they build on and everything built on them. A card whose name is exactly the search text wins over partial matches, so "If" does not also bring in "ElseIf". While a search is active the cards that remain glide into a tidy tree of their own, whatever places they were dragged to; clearing the search glides every card back to where it was. Moving cards during a search is not saved.
- The filters, the card style and the background apply here as they do on the shelves. Two more choices sit on the page itself: the direction of the arrows (top to bottom or left to right) and their shape (curved, straight or elbow).

Everything is stored in the library file. A card lists what it builds on in `dependsOn`, its dragged place in `position`, and the page's own choices are under `$graph`. Renaming a card file inside VS Code updates the cards that depend on it.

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

**What the extension touches.** It reads and writes the `.shelf` and `library.json` files in your workspace, lists the directories used as folder cards and folders, opens files you click, creates a file or directory when you ask for a new one, copies a background image next to the library when you pick one from elsewhere and agree, and does not make network requests. The lesson graph is a panel with no access to the network or to files. The only command it ever runs is the one in the `library.runCommand` setting, and only when you press run on a lesson. Installing a `.vsix` with `code --install-extension` runs no scripts.

## Run

The play button on a lesson, the run button in the editor title, Ctrl+Alt+Enter or the hover link runs `dotnet run <file>` in a terminal from the lesson's folder. Change the command with the `library.runCommand` setting, where `${file}` is the lesson path.

## Development

```
npm install
npm run check
npm run build
npm run package
```

## Filter syntax

The filter box also takes prefixes for people who prefer typing: `color:blue`, `tag:basics`, `cat:week`, `day:2026-10`. Every term must match, and quotes keep spaces in a term.
