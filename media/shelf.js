// The page behind a library.shelf file. It draws the model the extension sends and
// posts back what the person asked for; it never reads or writes files itself.
//
// There are three pages: the shelves (every category with its cards as tiles), the graph
// (the same cards as nodes, with arrows for what builds on what; drawn by graph.js) and a
// card page (one card with its lessons), reached by clicking a tile or a node.
(function () {
   const vscode = acquireVsCodeApi();

   const shelvesEl = document.getElementById("shelves");
   const search = document.getElementById("search");
   const countEl = document.getElementById("count");
   const menuEl = document.getElementById("menu");
   const detailsEl = document.getElementById("details");
   const appearanceEl = document.getElementById("appearance");

   const saved = vscode.getState() || {};
   const savedView = saved.view || {};
   // "home" is the overview a card page returns to: the shelves or the graph.
   let home = saved.home === "graph" ? "graph" : "shelves";
   let view = savedView.page === "card" && typeof savedView.key === "string" ? { page: "card", key: savedView.key } : { page: home };
   let graphView = saved.graphView && Number.isFinite(saved.graphView.k) ? saved.graphView : null;
   const queries = { shelves: typeof saved.query === "string" ? saved.query : "", card: "" };

   const filterButton = document.getElementById("filter");
   const filterCount = document.getElementById("filter-count");
   const filterPanel = document.getElementById("filter-panel");
   const filterBar = document.getElementById("filter-bar");

   // What the search box looks at, and which cards are shown at all. Inside one group any
   // selected value is enough; across groups every group has to agree.
   const UNCATEGORIZED = "";
   const FIELDS = [
      ["names", "Names and categories"],
      ["descriptions", "Descriptions"],
      ["lessons", "Items"],
      ["tags", "Tags"],
   ];
   const GROUPS = [
      ["categories", "Category"],
      ["colors", "Color"],
      ["tags", "Tag"],
   ];
   const filters = loadFilters(saved.filters || {});

   let model = null;
   let shelvesScroll = 0;
   let lessonView = saved.lessonView === "graph" ? "graph" : "list";
   const lessonGraphs = saved.lessonGraphs && typeof saved.lessonGraphs === "object" ? saved.lessonGraphs : {};
   let details = loadDetails(saved.details);
   let detailsBuilt = "";
   let detailsParts = null;
   let drafts = {};
   let pending = {};
   let pendingTimer = 0;
   let creating = null;
   let awaiting = "";
   let renaming = null;
   let quick = {};
   let appearance = null;
   let appearanceParts = null;
   let dragging = "";
   let menuOpener = null;
   let dropMark = null;
   let deferred = false;
   let painting = false;

   function loadFilters(raw) {
      const strings = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === "string") : []);
      const fields = raw.fields || {};
      const loaded = { categories: strings(raw.categories), colors: strings(raw.colors), tags: strings(raw.tags), fields: {} };
      for (const [key] of FIELDS) {
         loaded.fields[key] = fields[key] !== false;
      }
      return loaded;
   }

   function saveState() {
      vscode.setState({ view, home, graphView, query: queries.shelves, filters, lessonView, lessonGraphs, details });
   }

   function el(tag, className, text) {
      const node = document.createElement(tag);
      if (className) {
         node.className = className;
      }
      if (text) {
         node.textContent = text;
      }
      return node;
   }

   function plural(count, noun) {
      return `${count} ${noun}${count === 1 ? "" : "s"}`;
   }

   function act(action, ref) {
      vscode.postMessage({ type: "action", action, ref });
   }

   function accent(node, color) {
      if (color) {
         node.style.setProperty("--accent", color);
      }
   }

   function terms(text) {
      return text.toLowerCase().split(/\s+/).filter(Boolean);
   }

   function matchesAll(parts, wanted) {
      const haystack = parts.join("\n").toLowerCase();
      return wanted.every((term) => haystack.includes(term));
   }

   // ---------- model lookups ----------

   function allShelves() {
      const shelves = model.categories.map((category) => ({ category, cards: category.cards }));
      if (model.uncategorized.length) {
         shelves.push({ category: null, cards: model.uncategorized });
      }
      return shelves;
   }

   function findCard(key) {
      for (const shelf of allShelves()) {
         const index = shelf.cards.findIndex((card) => card.key === key);
         if (index >= 0) {
            return { card: shelf.cards[index], category: shelf.category, siblings: shelf.cards, index };
         }
      }
      return null;
   }

   // ---------- navigation ----------

   function openCardPage(key) {
      if (view.page === "shelves") {
         shelvesScroll = shelvesEl.scrollTop;
      }
      if (view.page !== "card") {
         home = view.page;
      }
      view = { page: "card", key };
      queries.card = "";
      saveState();
      render();
      shelvesEl.scrollTop = 0;
   }

   function backToShelves() {
      view = { page: home };
      saveState();
      render();
      shelvesEl.scrollTop = home === "shelves" ? shelvesScroll : 0;
   }

   function showHome(page) {
      if (view.page === page) {
         return;
      }
      if (view.page === "shelves") {
         shelvesScroll = shelvesEl.scrollTop;
      }
      home = page;
      view = { page };
      saveState();
      render();
      shelvesEl.scrollTop = page === "shelves" ? shelvesScroll : 0;
   }

   // ---------- rendering ----------

   function render() {
      renderPage();
      renderDetails();
   }

   function renderPage() {
      const kept = keptFocus();
      painting = true;
      try {
         paintPage();
      } finally {
         painting = false;
      }
      restoreFocus(kept);
      syncAppearance();
   }

   function keptFocus() {
      const active = document.activeElement;
      if (!active || !shelvesEl.contains(active) || !active.dataset.keep) {
         return null;
      }
      const typing = active.tagName === "INPUT";
      return { id: active.dataset.keep, start: typing ? active.selectionStart : null, end: typing ? active.selectionEnd : null };
   }

   function keptNode(id) {
      return [...shelvesEl.querySelectorAll("[data-keep]")].find((node) => node.dataset.keep === id) || null;
   }

   function focusKept(id) {
      const node = keptNode(id);
      if (node) {
         node.focus({ preventScroll: true });
      }
      return node;
   }

   function restoreFocus(kept) {
      if (!kept) {
         return;
      }
      const node = focusKept(kept.id);
      if (node && kept.start !== null) {
         node.setSelectionRange(kept.start, kept.end);
      }
   }

   function paintPage() {
      hideMenu();
      shelvesEl.replaceChildren();
      countEl.textContent = "";
      filterBar.hidden = true;
      filterButton.hidden = !model || !model.inWorkspace || view.page === "card";
      shelvesEl.classList.toggle("graph-mode", view.page === "graph" && !filterButton.hidden);
      search.disabled = false;
      for (const page of ["shelves", "graph"]) {
         const tab = document.getElementById(`page-${page}`);
         const current = view.page === "card" ? home : view.page;
         tab.setAttribute("aria-selected", String(page === current));
      }
      document.getElementById("card-style").hidden = filterButton.hidden;
      if (filterButton.hidden) {
         hideFilterPanel();
      }
      if (!model) {
         return;
      }
      if (!model.inWorkspace) {
         shelvesEl.append(notice("This file is outside the open folder.", "Open the folder that contains it so the Library can read its modules."));
         return;
      }
      if (view.page === "card") {
         const found = findCard(view.key);
         if (found) {
            search.placeholder = lessonView === "graph" ? "Search an item to see what it builds on and what builds on it" : "Search the items of this module";
            search.value = queries.card;
            renderCardPage(found);
            return;
         }
         // The card was removed or renamed while its page was open.
         view = { page: home };
         saveState();
      }
      if (view.page === "graph") {
         search.placeholder = "Search a module to see what it builds on and what builds on it";
         search.value = queries.shelves;
         pruneFilters();
         window.ShelfGraph.render(app, shelvesEl);
         renderFilterBar();
         if (!filterPanel.hidden) {
            renderFilterPanel();
         }
         return;
      }
      search.placeholder = "Search modules and items";
      search.value = queries.shelves;
      renderShelves();
   }

   function notice(title, hint) {
      const box = el("div", "notice");
      box.append(el("p", "notice-title", title), el("p", "notice-hint", hint));
      return box;
   }

   function button(className, text, title, onClick) {
      const node = el("button", className, text);
      if (title) {
         node.title = title;
         node.setAttribute("aria-label", title);
      }
      node.addEventListener("click", (event) => {
         event.stopPropagation();
         onClick(event);
      });
      return node;
   }

   function iconButton(symbol, title, onClick) {
      return button("icon", symbol, title, onClick);
   }

   // ---------- shelves page ----------

   function renderShelves() {
      const wanted = terms(queries.shelves);
      const shelves = allShelves();
      const empty = !shelves.length;
      const loose = !!creating && creating.category === UNCATEGORIZED;
      if (!model.uncategorized.length && (empty || loose)) {
         shelves.push({ category: null, cards: [] });
      }
      pruneFilters();
      const narrowing = wanted.length > 0 || selectedCount() > 0;
      let total = 0;
      let shown = 0;
      if (empty) {
         shelvesEl.append(notice("This library is empty.", "Use New Module to add a file, or New Category to start a shelf."));
      }
      for (const shelf of shelves) {
         const name = shelf.category ? shelf.category.name : "";
         const visible = shelf.cards.filter((card) => cardPasses(card, shelf.category) && cardMatches(card, name, wanted));
         const adding = !!creating && creating.category === name;
         total += shelf.cards.length;
         shown += visible.length;
         if (narrowing && !visible.length && !adding) {
            continue;
         }
         shelvesEl.append(renderShelf(shelf.category, visible));
      }
      if (creating && !shelvesEl.querySelector(".new-form")) {
         creating = null;
      }

      countEl.textContent = narrowing ? `${shown} of ${plural(total, "module")}` : plural(total, "module");
      if (!empty && narrowing && !shown) {
         shelvesEl.append(notice("Nothing matches the search and filters.", "Clear the search box, or change the filters with the funnel button."));
      }
      renderFilterBar();
      if (!filterPanel.hidden) {
         renderFilterPanel();
      }
   }

   function cardMatches(card, categoryName, wanted) {
      if (!wanted.length) {
         return true;
      }
      const { fields } = filters;
      const parts = [];
      if (fields.names) {
         parts.push(card.label, card.fileName, card.key, categoryName);
      }
      if (fields.descriptions) {
         parts.push(card.description);
      }
      for (const lesson of card.lessons) {
         if (fields.lessons) {
            parts.push(lesson.label, lesson.name, lesson.detail);
         }
         if (fields.tags) {
            parts.push(...lesson.tags);
         }
      }
      return matchesAll(parts, wanted);
   }

   // ---------- filters ----------

   // A card without a color of its own takes the color of its shelf.
   function colorOf(card, category) {
      return card.color || (category ? category.color : "");
   }

   function colorLabel(css) {
      const id = css.replace(/^var\(--vscode-/, "").replace(/\)$/, "");
      if (id === "descriptionForeground") {
         return "gray";
      }
      return id.startsWith("charts-") ? id.slice("charts-".length) : id;
   }

   function filterOptions() {
      const categories = model.categories.map((category) => category.name);
      if (model.uncategorized.length) {
         categories.push(UNCATEGORIZED);
      }
      const colors = new Set();
      const tags = new Set();
      for (const shelf of allShelves()) {
         for (const card of shelf.cards) {
            const color = colorOf(card, shelf.category);
            if (color) {
               colors.add(color);
            }
            for (const lesson of card.lessons) {
               lesson.tags.forEach((tag) => tags.add(tag));
            }
         }
      }
      return { categories, colors: [...colors], tags: [...tags].sort((a, b) => a.localeCompare(b)) };
   }

   // Drops selections that no longer exist, for example after a category was renamed.
   function pruneFilters() {
      const options = filterOptions();
      for (const [group] of GROUPS) {
         const kept = filters[group].filter((value) => options[group].includes(value));
         if (kept.length !== filters[group].length) {
            filters[group] = kept;
            saveState();
         }
      }
   }

   function selectedCount() {
      return filters.categories.length + filters.colors.length + filters.tags.length;
   }

   function fieldsNarrowed() {
      return FIELDS.some(([key]) => !filters.fields[key]);
   }

   function cardPasses(card, category) {
      if (filters.categories.length && !filters.categories.includes(category ? category.name : UNCATEGORIZED)) {
         return false;
      }
      if (filters.colors.length && !filters.colors.includes(colorOf(card, category))) {
         return false;
      }
      if (filters.tags.length && !card.lessons.some((lesson) => lesson.tags.some((tag) => filters.tags.includes(tag)))) {
         return false;
      }
      return true;
   }

   function valueLabel(group, value) {
      if (group === "categories") {
         return value === UNCATEGORIZED ? "Uncategorized" : value;
      }
      return group === "colors" ? colorLabel(value) : value;
   }

   function toggleValue(group, value) {
      const list = filters[group];
      const index = list.indexOf(value);
      if (index >= 0) {
         list.splice(index, 1);
      } else {
         list.push(value);
      }
      saveState();
      render();
   }

   function clearFilters() {
      for (const [group] of GROUPS) {
         filters[group] = [];
      }
      for (const [key] of FIELDS) {
         filters.fields[key] = true;
      }
      saveState();
      render();
   }

   function chip(text, pressed, color, onClick) {
      const node = el("button", "chip");
      node.setAttribute("aria-pressed", String(pressed));
      if (color) {
         const swatch = el("span", "chip-swatch");
         swatch.style.setProperty("--accent", color);
         node.append(swatch);
      }
      node.append(el("span", "", text));
      node.addEventListener("click", onClick);
      return node;
   }

   function renderFilterPanel() {
      const focused = document.activeElement && filterPanel.contains(document.activeElement) ? document.activeElement.dataset.id : null;
      const options = filterOptions();
      filterPanel.replaceChildren();

      const searchIn = el("div", "filter-group");
      searchIn.append(el("div", "filter-title", "Search in"));
      const fieldChips = el("div", "chips");
      for (const [key, label] of FIELDS) {
         const node = chip(label, filters.fields[key], "", () => {
            const others = FIELDS.some(([other]) => other !== key && filters.fields[other]);
            // The search has to look somewhere, so the last one stays on.
            if (filters.fields[key] && !others) {
               return;
            }
            filters.fields[key] = !filters.fields[key];
            saveState();
            render();
         });
         node.dataset.id = `field:${key}`;
         fieldChips.append(node);
      }
      searchIn.append(fieldChips);
      filterPanel.append(searchIn);

      for (const [group, title] of GROUPS) {
         if (!options[group].length) {
            continue;
         }
         const box = el("div", "filter-group");
         box.append(el("div", "filter-title", `Show only: ${title.toLowerCase()}`));
         const chips = el("div", "chips");
         for (const value of options[group]) {
            const node = chip(valueLabel(group, value), filters[group].includes(value), group === "colors" ? value : "", () => toggleValue(group, value));
            node.dataset.id = `${group}:${value}`;
            chips.append(node);
         }
         box.append(chips);
         filterPanel.append(box);
      }

      const foot = el("div", "filter-foot");
      const clear = button("link", "Clear all filters", "", clearFilters);
      clear.dataset.id = "clear";
      clear.disabled = !selectedCount() && !fieldsNarrowed();
      foot.append(clear);
      filterPanel.append(foot);

      // Clicking a chip redraws the panel; put the focus back where it was.
      if (focused) {
         const again = [...filterPanel.querySelectorAll("button")].find((node) => node.dataset.id === focused);
         if (again) {
            again.focus();
         }
      }
   }

   function renderFilterBar() {
      const count = selectedCount() + (fieldsNarrowed() ? 1 : 0);
      filterCount.textContent = count ? String(count) : "";
      filterButton.classList.toggle("active", count > 0);
      filterBar.replaceChildren();
      filterBar.hidden = count === 0;
      if (!count) {
         return;
      }
      for (const [group, title] of GROUPS) {
         for (const value of filters[group]) {
            const label = `${title}: ${valueLabel(group, value)}`;
            const node = chip(`${label} ×`, true, group === "colors" ? value : "", () => toggleValue(group, value));
            node.title = `Remove the filter ${label}`;
            filterBar.append(node);
         }
      }
      if (fieldsNarrowed()) {
         const names = FIELDS.filter(([key]) => filters.fields[key]).map(([, label]) => label.toLowerCase());
         filterBar.append(el("span", "filter-note", `Searching only ${names.join(", ")}`));
      }
      filterBar.append(button("link", "Clear", "Clear all filters", clearFilters));
   }

   function showFilterPanel() {
      renderFilterPanel();
      filterPanel.hidden = false;
      filterButton.setAttribute("aria-expanded", "true");
      const anchor = filterButton.getBoundingClientRect();
      const box = filterPanel.getBoundingClientRect();
      filterPanel.style.left = `${Math.max(4, Math.min(anchor.left, window.innerWidth - box.width - 4))}px`;
      filterPanel.style.top = `${anchor.bottom + 4}px`;
      const first = filterPanel.querySelector("button");
      if (first) {
         first.focus();
      }
   }

   function hideFilterPanel() {
      filterPanel.hidden = true;
      filterButton.setAttribute("aria-expanded", "false");
   }

   filterButton.addEventListener("click", () => {
      if (filterPanel.hidden) {
         showFilterPanel();
      } else {
         hideFilterPanel();
      }
   });
   filterPanel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
         event.stopPropagation();
         hideFilterPanel();
         filterButton.focus();
      }
   });
   document.addEventListener("pointerdown", (event) => {
      if (!filterPanel.hidden && !filterPanel.contains(event.target) && !filterButton.contains(event.target)) {
         hideFilterPanel();
      }
   });
   window.addEventListener("resize", hideFilterPanel);

   function renderShelf(category, cards) {
      const shelfName = category ? category.name : UNCATEGORIZED;
      const section = el("section", "shelf");
      const head = el("header", "shelf-head");
      section.dataset.shelf = shelfName;
      accent(section, category ? category.color : "");

      head.append(el("span", "swatch"), el("h2", "", category ? category.name : "Uncategorized"));
      if (category && category.description) {
         head.append(el("span", "shelf-desc", category.description));
      }
      head.append(el("span", "shelf-count", plural(cards.length, "module")), el("span", "spacer"));

      if (category) {
         const ref = { kind: "category", name: category.name };
         head.append(
            iconButton("+", `New module in ${category.name}`, () => startCreating(shelfName)),
            iconButton("⋯", `More actions for ${category.name}`, (event) => menuAtElement(event.currentTarget, categoryMenu(ref))),
         );
         head.addEventListener("contextmenu", (event) => {
            event.preventDefault();
            showMenu(event.clientX, event.clientY, categoryMenu(ref));
         });
      } else {
         head.append(iconButton("+", "New module", () => startCreating(UNCATEGORIZED)));
      }

      const tiles = el("div", "tiles");
      for (const card of cards) {
         tiles.append(renderTile(card, category));
      }
      if (!cards.length) {
         tiles.append(el("p", "shelf-empty", "No modules on this shelf yet."));
      }
      tiles.append(creating && creating.category === shelfName ? newForm(shelfName) : newTile(shelfName));
      section.append(head, tiles);
      section.addEventListener("dragover", (event) => dragOver(section, event));
      section.addEventListener("dragleave", (event) => {
         if (!section.contains(event.relatedTarget)) {
            clearDropMark();
         }
      });
      section.addEventListener("drop", (event) => dropOn(section, event));
      return section;
   }

   function newTile(shelfName) {
      const label = shelfName ? `New module in ${shelfName}` : "New module";
      const node = el("button", "new-tile");
      node.type = "button";
      node.title = label;
      node.setAttribute("aria-label", label);
      node.dataset.keep = `new:${shelfName}`;
      node.append(svgIcon(PLUS, 18), el("span", "new-tile-label", "New module"));
      node.addEventListener("click", () => startCreating(shelfName));
      return node;
   }

   function finalName(typed, kind) {
      const trimmed = typed.trim();
      if (!trimmed || kind !== "file") {
         return trimmed;
      }
      return trimmed.lastIndexOf(".") > 0 ? trimmed : `${trimmed}.md`;
   }

   function nameProblem(typed, kind) {
      const trimmed = typed.trim();
      if (!trimmed) {
         return "Type a name first.";
      }
      if (/[\\/:*?"<>|\u0000-\u001f\u007f]/.test(trimmed)) {
         return 'A file name, without folders or the characters \\ / : * ? " < > |';
      }
      if (/^\.+$/.test(trimmed)) {
         return "The name cannot be only dots.";
      }
      if (trimmed.endsWith(".")) {
         return "The name cannot end with a dot.";
      }
      if (trimmed.startsWith("$")) {
         return "The name cannot start with $. The library keeps those names for its own settings.";
      }
      const name = finalName(trimmed, kind);
      if (name.length > TITLE_MAX) {
         return `The name is too long. Keep it under ${TITLE_MAX} characters.`;
      }
      const wanted = name.toLowerCase();
      const taken = allShelves().some((shelf) => shelf.cards.some((card) => card.key.toLowerCase() === wanted));
      return taken ? `${name} is already a module in this library.` : "";
   }

   function creatingHint() {
      const name = finalName(creating.name, creating.kind);
      const where = creating.category ? ` in ${creating.category}` : "";
      if (creating.busy) {
         return `Creating ${name}${where}`;
      }
      return name ? `Enter creates ${name}${where}. Esc cancels.` : "Enter creates it. Esc cancels.";
   }

   function newForm(shelfName) {
      const form = el("div", "new-form");
      const caption = el("label", "new-form-label", "Name");
      const input = el("input", "new-form-input");
      const kinds = el("div", "new-kinds");
      const note = el("p", "new-form-note" + (creating.error ? " error" : ""), creating.error || creatingHint());
      form.setAttribute("role", "group");
      form.setAttribute("aria-label", shelfName ? `New module in ${shelfName}` : "New module");
      caption.htmlFor = "new-name";
      input.id = "new-name";
      input.type = "text";
      input.value = creating.name;
      input.maxLength = TITLE_MAX;
      input.spellcheck = false;
      input.readOnly = creating.busy;
      input.placeholder = creating.kind === "folder" ? "week-3" : "loops.md";
      input.dataset.keep = "new-name";
      input.setAttribute("aria-describedby", "new-form-note");
      input.setAttribute("aria-invalid", String(!!creating.error));
      note.id = "new-form-note";
      if (creating.error) {
         note.setAttribute("role", "alert");
      }
      input.addEventListener("input", () => {
         creating.name = input.value;
         creating.error = "";
         input.setAttribute("aria-invalid", "false");
         note.className = "new-form-note";
         note.removeAttribute("role");
         note.textContent = creatingHint();
      });
      input.addEventListener("keydown", (event) => {
         if (event.key === "Enter") {
            event.preventDefault();
            submitCreating();
         }
      });
      form.addEventListener("keydown", (event) => {
         if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            cancelCreating();
         }
      });
      kinds.setAttribute("role", "group");
      kinds.setAttribute("aria-label", "Kind of module");
      const kind = (value, label, title) => {
         const node = el("button", "new-kind", label);
         node.type = "button";
         node.title = title;
         node.dataset.keep = `new-kind:${value}`;
         node.setAttribute("aria-pressed", String(creating.kind === value));
         node.disabled = creating.busy;
         node.addEventListener("click", () => pickKind(value));
         return node;
      };
      kinds.append(
         kind("file", "File", "Create a new file next to the library. No extension means .md"),
         kind("folder", "Folder", "Create a new folder next to the library"),
         kind("existing", "Existing", "Pick files or folders that are already there"),
      );
      form.append(caption, input, kinds, note);
      return form;
   }

   function startCreating(shelfName) {
      if (!model || !model.inWorkspace) {
         return;
      }
      if (view.page !== "shelves") {
         showHome("shelves");
      }
      closeAppearance(false);
      renaming = null;
      if (!creating || creating.category !== shelfName) {
         creating = { category: shelfName, name: "", kind: "file", error: "", busy: false };
      }
      refresh();
      const input = focusKept("new-name");
      if (input && input.scrollIntoView) {
         input.scrollIntoView({ block: "nearest" });
      }
   }

   function cancelCreating() {
      if (!creating) {
         return;
      }
      const shelfName = creating.category;
      creating = null;
      refresh();
      focusKept(`new:${shelfName}`);
   }

   function pickKind(value) {
      if (!creating || creating.busy) {
         return;
      }
      if (value === "existing") {
         const shelfName = creating.category;
         vscode.postMessage({ type: "addExisting", category: shelfName });
         creating = null;
         refresh();
         focusKept(`new:${shelfName}`);
         return;
      }
      creating.kind = value;
      creating.error = "";
      refresh();
      focusKept("new-name");
   }

   function submitCreating() {
      if (!creating || creating.busy) {
         return;
      }
      const problem = nameProblem(creating.name, creating.kind);
      if (problem) {
         creating.error = problem;
         refresh();
         return;
      }
      creating.busy = true;
      vscode.postMessage({ type: "createCard", category: creating.category, name: creating.name.trim(), kind: creating.kind });
      refresh();
   }

   function created(message) {
      if (creating && creating.busy && creating.category === message.category) {
         creating = null;
      }
      awaiting = message.key;
      refresh();
      openAwaited();
   }

   function createFailed(message) {
      if (!creating || !creating.busy || creating.category !== message.category) {
         return;
      }
      creating.busy = false;
      creating.error = message.reason;
      refresh();
      focusKept("new-name");
   }

   function openAwaited() {
      if (!awaiting || !model || !findCard(awaiting)) {
         return;
      }
      const key = awaiting;
      awaiting = "";
      if (view.page !== "shelves") {
         return;
      }
      openDetails({ kind: "card", key });
      const tile = keptNode(`tile:${key}`);
      if (tile && tile.scrollIntoView) {
         tile.scrollIntoView({ block: "nearest" });
      }
   }

   function quickSet(key, field, value) {
      const fields = quick[key] || (quick[key] = {});
      fields[field] = { value, at: Date.now() };
      overlayQuick();
   }

   function settleQuick() {
      for (const key of Object.keys(quick)) {
         const found = findCard(key);
         const fields = quick[key];
         for (const field of Object.keys(fields)) {
            if (!found || Date.now() - fields[field].at >= DRAFT_MS || found.card[field] === fields[field].value) {
               delete fields[field];
            }
         }
         if (!Object.keys(fields).length) {
            delete quick[key];
         }
      }
   }

   function overlayQuick() {
      for (const key of Object.keys(quick)) {
         const found = findCard(key);
         if (!found) {
            continue;
         }
         const fields = quick[key];
         for (const field of Object.keys(fields)) {
            found.card[field] = fields[field].value;
         }
         if (fields.title) {
            found.card.label = found.card.title || found.card.fileName;
         }
      }
   }

   function quickPatch(key, field, value, shown) {
      if (isEditing({ kind: "card", key })) {
         flushDetails();
         delete drafts[field];
      }
      quickSet(key, field, shown);
      vscode.postMessage({ type: "cardDetails", card: key, patch: { [field]: value } });
      refresh();
   }

   function startRenaming(key) {
      const found = model ? findCard(key) : null;
      if (!found) {
         return;
      }
      if (view.page !== "shelves") {
         openDetails({ kind: "card", key });
         return;
      }
      closeAppearance(false);
      renaming = { key, value: found.card.label };
      refresh();
      const input = focusKept("rename");
      if (input) {
         input.select();
      }
   }

   function commitRenaming(refocus) {
      if (!renaming) {
         return;
      }
      const { key, value } = renaming;
      renaming = null;
      const found = findCard(key);
      const text = normalizeText(value);
      const title = found && text === found.card.fileName ? "" : text;
      if (found && title !== found.card.title && title.length <= TITLE_MAX) {
         quickPatch(key, "title", title, title);
      } else {
         refresh();
      }
      if (refocus) {
         focusKept(`tile:${key}`);
      }
   }

   function cancelRenaming() {
      if (!renaming) {
         return;
      }
      const { key } = renaming;
      renaming = null;
      refresh();
      focusKept(`tile:${key}`);
   }

   function renameInput(card) {
      const input = el("input", "tile-rename");
      input.type = "text";
      input.value = renaming.value;
      input.maxLength = TITLE_MAX;
      input.spellcheck = false;
      input.dataset.keep = "rename";
      input.setAttribute("aria-label", "Module title");
      input.title = `Title of ${card.fileName}. Enter saves, Escape cancels`;
      input.addEventListener("input", () => {
         renaming.value = input.value;
      });
      input.addEventListener("keydown", (event) => {
         if (event.key === "Enter") {
            event.preventDefault();
            commitRenaming(true);
         } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            cancelRenaming();
         }
      });
      input.addEventListener("blur", () => {
         const session = renaming;
         if (painting || !session) {
            return;
         }
         setTimeout(() => {
            if (renaming === session) {
               commitRenaming(false);
            }
         }, 0);
      });
      return input;
   }

   function tileTools(card, ref) {
      const tools = el("div", "tile-tools");
      const looking = !!appearance && appearance.key === card.key;
      const edit = glyphButton(PENCIL, "tile-edit", `Edit details of ${card.label}`, () => openDetails(ref));
      const look = glyphButton(PALETTE, "tile-look", `Color and icon of ${card.label}`, (event) => toggleAppearance(card.key, event.currentTarget));
      const more = glyphButton(DOTS, "tile-more", `More actions for ${card.label}`, (event) => menuAtElement(event.currentTarget, cardMenu(card, ref)));
      tools.setAttribute("role", "toolbar");
      tools.setAttribute("aria-label", `Actions for ${card.label}`);
      edit.dataset.keep = `edit:${card.key}`;
      look.dataset.keep = `look:${card.key}`;
      more.dataset.keep = `more:${card.key}`;
      look.dataset.key = card.key;
      look.setAttribute("aria-haspopup", "dialog");
      look.setAttribute("aria-expanded", String(looking));
      more.setAttribute("aria-haspopup", "menu");
      tools.append(edit, look, more);
      return tools;
   }

   function toggleAppearance(key, anchor) {
      if (appearance && appearance.key === key) {
         closeAppearance(true);
         return;
      }
      openAppearance(key, anchor);
   }

   function openAppearance(key, anchor) {
      hideMenu();
      const colors = el("div", "look-row");
      const icons = el("div", "look-row");
      colors.setAttribute("role", "group");
      colors.setAttribute("aria-label", "Color");
      icons.setAttribute("role", "group");
      icons.setAttribute("aria-label", "Icon");
      appearanceEl.replaceChildren(el("span", "look-title", "Color"), colors, el("span", "look-title", "Icon"), icons);
      const place = anchor.getBoundingClientRect();
      appearance = { key };
      appearanceParts = { colors, icons };
      appearanceEl.hidden = false;
      refresh();
      const box = appearanceEl.getBoundingClientRect();
      appearanceEl.style.left = `${Math.max(4, Math.min(place.left, window.innerWidth - box.width - 4))}px`;
      appearanceEl.style.top = `${Math.max(4, Math.min(place.bottom + 4, window.innerHeight - box.height - 4))}px`;
      const first = appearanceEl.querySelector('[aria-pressed="true"]') || appearanceEl.querySelector("button");
      if (first) {
         first.focus();
      }
   }

   function closeAppearance(refocus) {
      if (!appearance) {
         return;
      }
      const { key } = appearance;
      appearance = null;
      appearanceParts = null;
      appearanceEl.hidden = true;
      appearanceEl.replaceChildren();
      const tile = keptNode(`tile:${key}`);
      const look = keptNode(`look:${key}`);
      if (tile) {
         tile.classList.remove("looking");
      }
      if (look) {
         look.setAttribute("aria-expanded", "false");
      }
      if (look && refocus) {
         look.focus();
      }
   }

   function syncAppearance() {
      if (!appearance) {
         return;
      }
      const found = model && view.page === "shelves" ? findCard(appearance.key) : null;
      if (!found) {
         closeAppearance(false);
         return;
      }
      const { card } = found;
      const { key } = card;
      appearanceEl.setAttribute("aria-label", `Color and icon of ${card.label}`);
      fill(appearanceParts.colors, swatchNodes(card, (name, css) => quickPatch(key, "color", name, css)));
      fill(
         appearanceParts.icons,
         iconNodes(
            card,
            (name, spec) => quickPatch(key, "icon", name, spec),
            () => {
               closeAppearance(false);
               act("setIcon", { kind: "card", key });
            },
         ),
      );
   }

   appearanceEl.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
         event.stopPropagation();
         closeAppearance(true);
         return;
      }
      if (event.key !== "Tab") {
         return;
      }
      const stops = [...appearanceEl.querySelectorAll("button:not([disabled])")];
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (!first) {
         return;
      }
      if (event.shiftKey && document.activeElement === first) {
         event.preventDefault();
         last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
         event.preventDefault();
         first.focus();
      }
   });
   document.addEventListener("pointerdown", (event) => {
      if (appearance && !appearanceEl.contains(event.target) && !event.target.closest(".tile-look")) {
         closeAppearance(false);
      }
   });
   window.addEventListener("blur", () => closeAppearance(false));
   window.addEventListener("resize", () => closeAppearance(false));
   shelvesEl.addEventListener("wheel", () => closeAppearance(false), { passive: true });

   function shelfCards(shelfName) {
      if (!shelfName) {
         return model.uncategorized;
      }
      const category = model.categories.find((candidate) => candidate.name === shelfName);
      return category ? category.cards : null;
   }

   function clearDropMark() {
      if (!dropMark) {
         return;
      }
      dropMark.section.classList.remove("drop-target");
      if (dropMark.tile) {
         dropMark.tile.classList.remove("drop-before", "drop-after");
      }
      dropMark = null;
   }

   function dropPlace(section, event) {
      const tiles = [...section.querySelectorAll(".tile")].filter((tile) => tile.dataset.key !== dragging);
      for (const tile of tiles) {
         const box = tile.getBoundingClientRect();
         const above = event.clientY < box.top;
         const inRow = event.clientY <= box.bottom && event.clientX < box.left + box.width / 2;
         if (above || inRow) {
            return { category: section.dataset.shelf, before: tile.dataset.key, tile, side: "drop-before" };
         }
      }
      const last = tiles[tiles.length - 1] || null;
      return { category: section.dataset.shelf, before: afterTile(section.dataset.shelf, last), tile: last, side: "drop-after", atEnd: true };
   }

   function afterTile(shelfName, tile) {
      const cards = shelfCards(shelfName);
      if (!tile || !cards) {
         return "";
      }
      const index = cards.findIndex((card) => card.key === tile.dataset.key);
      const following = index < 0 ? [] : cards.slice(index + 1);
      const next = following.find((card) => card.key !== dragging);
      return next ? next.key : "";
   }

   function samePlace(place) {
      const found = findCard(dragging);
      if (!found || (found.category ? found.category.name : UNCATEGORIZED) !== place.category) {
         return false;
      }
      const following = found.siblings.slice(found.index + 1);
      const next = following.find((card) => keptNode(`tile:${card.key}`));
      if (place.atEnd) {
         return !next;
      }
      return (next ? next.key : "") === place.before;
   }

   function dragOver(section, event) {
      if (!dragging) {
         return;
      }
      event.preventDefault();
      if (event.dataTransfer) {
         event.dataTransfer.dropEffect = "move";
      }
      const place = dropPlace(section, event);
      clearDropMark();
      dropMark = { section, tile: samePlace(place) ? null : place.tile };
      section.classList.add("drop-target");
      if (dropMark.tile) {
         dropMark.tile.classList.add(place.side);
      }
   }

   function dropOn(section, event) {
      if (!dragging) {
         return;
      }
      event.preventDefault();
      const key = dragging;
      const place = dropPlace(section, event);
      const moved = !samePlace(place) && moveLocal(key, place);
      if (moved) {
         vscode.postMessage({ type: "moveCard", card: key, category: place.category, before: place.before });
      }
      endDrag();
      if (moved) {
         refresh();
         focusKept(`tile:${key}`);
      }
   }

   function moveLocal(key, place) {
      const found = findCard(key);
      const target = shelfCards(place.category);
      if (!found || !target) {
         return false;
      }
      found.siblings.splice(found.index, 1);
      const index = place.before ? target.findIndex((card) => card.key === place.before) : -1;
      target.splice(index < 0 ? target.length : index, 0, found.card);
      return true;
   }

   function startDrag(tile, card, event) {
      if (renaming || event.target.closest("input")) {
         event.preventDefault();
         return;
      }
      hideMenu();
      closeAppearance(false);
      dragging = card.key;
      if (event.dataTransfer) {
         event.dataTransfer.effectAllowed = "move";
         event.dataTransfer.setData("application/x-library-module", card.key);
      }
      const dragged = keptNode(`tile:${card.key}`) || tile;
      dragged.classList.add("dragging");
      document.body.classList.add("dragging-tile");
   }

   function endDrag() {
      if (!dragging) {
         return;
      }
      const dragged = keptNode(`tile:${dragging}`);
      if (dragged) {
         dragged.classList.remove("dragging");
      }
      dragging = "";
      clearDropMark();
      document.body.classList.remove("dragging-tile");
      if (deferred) {
         deferred = false;
         refresh();
         openAwaited();
      }
   }

   document.addEventListener("dragend", endDrag);
   document.addEventListener("pointerdown", endDrag);

   // The same elements serve every card style; the style sheet decides what shows and how.
   function renderTile(card, category) {
      const ref = { kind: "card", key: card.key };
      const editing = isEditing(ref);
      const renamed = !!renaming && renaming.key === card.key;
      const looking = !!appearance && appearance.key === card.key;
      const tile = el("article", "tile" + (card.exists ? "" : " missing") + (editing ? " selected" : "") + (renamed ? " renaming" : "") + (looking ? " looking" : ""));
      tile.tabIndex = 0;
      tile.draggable = !renamed;
      tile.dataset.key = card.key;
      tile.dataset.keep = `tile:${card.key}`;
      tile.setAttribute("role", "link");
      const hint = card.exists ? "Click to see its items. F2 renames it, dragging moves it" : "The library lists this module, but the file does not exist";
      tile.title = [card.label, card.description, hint].filter(Boolean).join("\n");
      // A card without a color of its own takes the color of its shelf, as on the graph.
      accent(tile, colorOf(card, category));

      // Only the cover style shows this: the card's initial on its own or its shelf's color.
      const cover = el("div", "tile-cover", (card.label.trim()[0] || "?").toUpperCase());
      cover.setAttribute("aria-hidden", "true");
      const coverColor = colorOf(card, category);
      if (coverColor) {
         tile.style.setProperty("--cover", coverColor);
      }
      tile.append(cover);

      const head = el("div", "tile-head");
      const mark = iconMark(card.icon);
      if (mark) {
         head.append(mark);
      }
      head.append(renamed ? renameInput(card) : el("div", "tile-title", card.label));
      tile.append(head, tileTools(card, ref));
      if (card.label !== card.fileName) {
         tile.append(el("div", "tile-file", card.fileName));
      }
      if (card.description) {
         tile.append(el("p", "tile-desc", card.description));
      }

      const foot = el("div", "tile-foot");
      const builds = card.dependsOn.map((key) => findCard(key)).filter(Boolean).map((found) => found.card.label);
      const counted = card.lessons.length ? plural(card.lessons.length, "item") : "No items";
      foot.append(el("span", "tile-meta", builds.length ? `${counted} · builds on ${builds.join(", ")}` : counted));
      if (!card.exists) {
         foot.append(el("span", "badge", "missing"));
      }
      tile.append(foot);

      tile.addEventListener("click", (event) => {
         if (!event.target.closest("button, input")) {
            openCardPage(card.key);
         }
      });
      tile.addEventListener("keydown", (event) => {
         if (event.target !== tile) {
            return;
         }
         if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openCardPage(card.key);
         } else if (event.key === "F2") {
            event.preventDefault();
            startRenaming(card.key);
         }
      });
      tile.addEventListener("contextmenu", (event) => {
         if (event.target.closest("input")) {
            return;
         }
         event.preventDefault();
         showMenu(event.clientX, event.clientY, cardMenu(card, ref));
      });
      tile.addEventListener("dragstart", (event) => startDrag(tile, card, event));
      return tile;
   }

   // ---------- card page ----------

   function renderCardPage({ card, category, siblings, index }) {
      const ref = { kind: "card", key: card.key };
      const page = el("section", "card-page");
      accent(page, card.color || (category ? category.color : ""));

      const crumbs = el("nav", "crumbs");
      crumbs.append(
         button("link", home === "graph" ? "← Graph" : "← Library", home === "graph" ? "Back to the graph (Escape)" : "Back to the shelves (Escape)", backToShelves),
         el("span", "crumb-sep", "/"),
         el("span", "", category ? category.name : "Uncategorized"),
         el("span", "crumb-sep", "/"),
         el("span", "crumb-current", card.label),
      );

      const head = el("header", "card-head");
      head.append(el("h1", "", card.label));
      if (card.label !== card.fileName) {
         head.append(el("div", "card-file", card.fileName));
      }
      if (card.description) {
         head.append(el("p", "card-desc", card.description));
      }
      if (!card.exists) {
         head.append(el("p", "card-missing", "The library lists this module, but the file does not exist."));
      }

      const actions = el("div", "card-actions");
      actions.append(button("btn primary", "Open Module", "", () => act("open", ref)));
      if (card.runnable) {
         actions.append(button("btn", "Run", "", () => act("run", ref)));
      }
      actions.append(
         button("btn", "Edit", "Edit the details of this module", () => openDetails(ref)),
         button("btn", "Add Existing Files", "Add existing files as items", () => act("addLesson", ref)),
         button("btn", "New Item", "Create a new file and add it as an item", () => act("newLessonFile", ref)),
         iconButton("⋯", `More actions for ${card.label}`, (event) => menuAtElement(event.currentTarget, cardMenu(card, ref))),
      );

      const relations = renderRelations(card);

      const wanted = terms(queries.card);
      const visible = card.lessons
         .map((lesson, i) => ({ lesson, number: i + 1 }))
         .filter(({ lesson }) => !wanted.length || matchesAll([lesson.label, lesson.name, lesson.detail, ...lesson.tags], wanted));
      countEl.textContent = wanted.length ? `${visible.length} of ${plural(card.lessons.length, "item")}` : plural(card.lessons.length, "item");

      const graphShown = lessonView === "graph" && card.lessons.length > 0;
      const bar = el("div", "lessons-bar");
      const toggle = el("div", "view-toggle");
      toggle.setAttribute("role", "group");
      toggle.setAttribute("aria-label", "How the items are shown");
      const listChip = chip("List", lessonView === "list", "", () => showLessons("list"));
      const graphChip = chip("Graph", lessonView === "graph", "", () => showLessons("graph"));
      listChip.title = "Show the items as a list";
      graphChip.title = "Show the items as a graph of what builds on what";
      toggle.append(listChip, graphChip);
      bar.append(el("h2", "lessons-heading", "Items"), el("span", "spacer"), toggle);

      page.classList.toggle("wide", graphShown);
      page.append(crumbs, head, actions);
      if (relations) {
         page.append(relations);
      }
      page.append(bar);

      const graphHost = el("div", "lesson-graph");
      if (graphShown) {
         page.append(graphHost);
      } else {
         const list = el("ol", "lesson-list");
         for (const { lesson, number } of visible) {
            list.append(renderLessonRow(card, lesson, number));
         }
         page.append(list);
         if (!card.lessons.length) {
            page.append(el("p", "lessons-empty", "This module has no items yet. Use New Item or Add Existing Files above."));
         } else if (!visible.length) {
            page.append(el("p", "lessons-empty", "No item matches the search."));
         }
      }

      const pager = el("footer", "pager");
      const previous = siblings[index - 1];
      const next = siblings[index + 1];
      if (previous) {
         pager.append(button("btn", `‹ ${previous.label}`, "Previous module on this shelf", () => openCardPage(previous.key)));
      }
      pager.append(el("span", "spacer"));
      if (next) {
         pager.append(button("btn", `${next.label} ›`, "Next module on this shelf", () => openCardPage(next.key)));
      }
      page.append(pager);
      shelvesEl.append(page);
      if (graphShown) {
         window.ShelfGraph.render(lessonApp(card, category), graphHost);
      }
   }

   function showLessons(mode) {
      if (lessonView === mode) {
         return;
      }
      lessonView = mode;
      saveState();
      if (mode === "graph") {
         window.ShelfGraph.requestFit();
      }
      render();
   }

   function lessonApp(card, category) {
      const store = lessonGraphs[card.key] || (lessonGraphs[card.key] = { positions: {}, view: null });
      const names = new Set(card.lessons.map((lesson) => lesson.name));
      const cardColor = colorOf(card, category);
      const lessonRef = (name) => ({ kind: "lesson", cardKey: card.key, name });
      const nodes = card.lessons.map((lesson) => ({
         key: lesson.name,
         label: lesson.label,
         fileName: lesson.fileName,
         description: [lesson.folder, lesson.detail].filter(Boolean).join(" · "),
         color: lesson.color,
         exists: lesson.exists,
         lessons: [],
         dependsOn: lesson.dependsOn.filter((name) => names.has(name)),
         position: store.positions ? store.positions[lesson.name] : undefined,
         lesson,
      }));
      return {
         el,
         button,
         notice,
         plural,
         showMenu,
         noun: "item",
         emptyHint: "Use New Item or Add Existing Files above.",
         scope: () => `lessons:${card.key}`,
         subtitle: (node) => node.lesson.folder || (node.label !== node.fileName ? node.fileName : node.lesson.tags.join(", ")),
         colorOf: (node) => node.color || cardColor,
         cardMatches: (node, _category, wanted) => matchesAll([node.label, node.key, node.lesson.detail, node.lesson.folder, ...node.lesson.tags], wanted),
         cardMenu: (node) => lessonMenu(node.lesson, lessonRef(node.key)),
         model: () => model,
         cardStyle: () => "classic",
         searchTerms: () => terms(queries.card),
         entries: () => nodes.map((node) => ({ card: node, category: null })),
         setCount(text) {
            countEl.textContent = text;
         },
         openCard: (name) => act("open", lessonRef(name)),
         post(message) {
            if (message.type === "link") {
               vscode.postMessage({ type: "lessonLink", card: card.key, prerequisite: message.prerequisite, lesson: message.card });
            } else if (message.type === "unlink") {
               vscode.postMessage({ type: "lessonUnlink", card: card.key, prerequisite: message.prerequisite, lesson: message.card });
            } else if (message.type === "positions") {
               store.positions = message.positions;
               saveState();
            } else if (message.type === "resetLayout") {
               store.positions = {};
               saveState();
               render();
            } else {
               if (message.type === "graphDirection") {
                  store.positions = {};
                  saveState();
               }
               vscode.postMessage(message);
            }
         },
         graphView: () => store.view,
         setGraphView(next) {
            store.view = { x: next.x, y: next.y, k: next.k };
            saveState();
         },
      };
   }

   // What this card builds on and what builds on it, as links to those cards.
   function renderRelations(card) {
      const all = allShelves().flatMap((shelf) => shelf.cards);
      const byKey = new Map(all.map((other) => [other.key, other]));
      const needs = card.dependsOn.filter((key) => key !== card.key && byKey.has(key)).map((key) => byKey.get(key));
      const neededBy = all.filter((other) => other.key !== card.key && other.dependsOn.includes(card.key));
      if (!needs.length && !neededBy.length) {
         return null;
      }
      const box = el("div", "relations");
      const row = (title, cards) => {
         if (!cards.length) {
            return;
         }
         const line = el("div", "relation-row");
         line.append(el("span", "relation-title", title));
         for (const other of cards) {
            line.append(button("chip", other.label, `Go to ${other.label}`, () => openCardPage(other.key)));
         }
         box.append(line);
      };
      row("Builds on", needs);
      row("Needed by", neededBy);
      return box;
   }

   function renderLessonRow(card, lesson, number) {
      const ref = { kind: "lesson", cardKey: card.key, name: lesson.name };
      const row = el("li", "lesson-row" + (lesson.exists ? "" : " missing") + (isEditing(ref) ? " selected" : ""));
      row.tabIndex = 0;
      row.dataset.keep = `lesson:${card.key}:${lesson.name}`;
      row.title = lesson.exists ? `Open ${lesson.name}` : "The library lists this file, but it does not exist";
      accent(row, lesson.color);

      const body = el("div", "lesson-body");
      body.append(el("div", "lesson-label", lesson.label));
      const under = [lesson.folder, lesson.label !== lesson.fileName ? lesson.fileName : "", lesson.detail].filter(Boolean).join(" · ");
      if (under) {
         body.append(el("div", "lesson-detail", under));
      }
      if (lesson.dependsOn.length) {
         const labels = lesson.dependsOn.map((name) => {
            const other = card.lessons.find((candidate) => candidate.name === name);
            return other ? other.label : `${name} (missing)`;
         });
         body.append(el("div", "lesson-detail lesson-needs", `Builds on ${labels.join(", ")}`));
      }
      row.append(el("span", "lesson-number", String(number)), body);

      if (lesson.tags.length) {
         const tags = el("div", "tags");
         for (const tag of lesson.tags) {
            tags.append(el("span", "tag", tag));
         }
         row.append(tags);
      }
      if (!lesson.exists) {
         row.append(el("span", "badge", "missing"));
      }
      if (lesson.runnable) {
         row.append(iconButton("▶", `Run ${lesson.fileName}`, () => act("run", ref)));
      }
      row.append(
         glyphButton(PENCIL, "row-edit", `Edit details of ${lesson.label}`, () => openDetails(ref)),
         iconButton("⋯", `More actions for ${lesson.label}`, (event) => menuAtElement(event.currentTarget, lessonMenu(lesson, ref))),
      );

      row.addEventListener("click", (event) => {
         if (!event.target.closest("button")) {
            act("open", ref);
         }
      });
      row.addEventListener("keydown", (event) => {
         if (event.target === row && event.key === "Enter") {
            act("open", ref);
         }
      });
      row.addEventListener("contextmenu", (event) => {
         event.preventDefault();
         showMenu(event.clientX, event.clientY, lessonMenu(lesson, ref));
      });
      return row;
   }

   // ---------- menus ----------

   const SEPARATOR = "separator";

   function cardMenu(card, ref) {
      return [
         { label: "Open", action: "open", ref },
         ...(card.runnable ? [{ label: "Run", action: "run", ref }] : []),
         SEPARATOR,
         { label: "Add Existing Files as Items...", action: "addLesson", ref },
         { label: "New Item...", action: "newLessonFile", ref },
         SEPARATOR,
         { label: "Edit Details...", run: () => openDetails({ kind: "card", key: ref.key }) },
         { label: "Rename...", run: () => startRenaming(ref.key) },
         { label: "Move to Category...", action: "moveToCategory", ref },
         { label: "Dependencies...", action: "setDependencies", ref },
         { label: "Icon...", action: "setIcon", ref },
         { label: "Color...", action: "setColor", ref },
         SEPARATOR,
         { label: "Remove from Library", action: "removeCard", ref },
      ];
   }

   function lessonMenu(lesson, ref) {
      return [
         { label: "Open", action: "open", ref },
         ...(lesson.runnable ? [{ label: "Run", action: "run", ref }] : []),
         SEPARATOR,
         { label: "Edit Details...", run: () => openDetails({ kind: "lesson", cardKey: ref.cardKey, name: ref.name }) },
         { label: "Dependencies...", action: "setDependencies", ref },
         { label: "Color...", action: "setColor", ref },
         SEPARATOR,
         { label: "Remove from Library", action: "removeLesson", ref },
      ];
   }

   function categoryMenu(ref) {
      return [
         { label: "New Module...", run: () => startCreating(ref.name) },
         SEPARATOR,
         { label: "Rename...", action: "renameCategory", ref },
         { label: "Edit Details...", action: "editDetails", ref },
         { label: "Icon...", action: "setIcon", ref },
         { label: "Color...", action: "setColor", ref },
         SEPARATOR,
         { label: "Remove Category...", action: "removeCategory", ref },
      ];
   }

   function menuAtElement(anchor, items) {
      const box = anchor.getBoundingClientRect();
      showMenu(box.left, box.bottom + 2, items);
   }

   function showMenu(x, y, items) {
      const active = document.activeElement;
      menuOpener = active && active !== document.body && !menuEl.contains(active) ? active : menuOpener;
      menuEl.replaceChildren();
      for (const item of items) {
         if (item === SEPARATOR) {
            menuEl.append(el("div", "menu-separator"));
            continue;
         }
         const entry = el("button", "menu-item", item.label);
         entry.setAttribute("role", "menuitem");
         entry.addEventListener("click", () => {
            hideMenu();
            if (item.run) {
               item.run();
            } else {
               act(item.action, item.ref);
            }
         });
         menuEl.append(entry);
      }
      menuEl.hidden = false;
      // Keep the menu inside the window.
      const box = menuEl.getBoundingClientRect();
      menuEl.style.left = `${Math.max(4, Math.min(x, window.innerWidth - box.width - 4))}px`;
      menuEl.style.top = `${Math.max(4, Math.min(y, window.innerHeight - box.height - 4))}px`;
      const first = menuEl.querySelector(".menu-item");
      if (first) {
         first.focus();
      }
   }

   function hideMenu() {
      menuEl.hidden = true;
      menuOpener = null;
   }

   function refocus(node) {
      if (!node) {
         return;
      }
      if (node.isConnected) {
         node.focus({ preventScroll: true });
      } else if (node.dataset && node.dataset.keep) {
         focusKept(node.dataset.keep);
      }
   }

   menuEl.addEventListener("keydown", (event) => {
      const items = [...menuEl.querySelectorAll(".menu-item")];
      const index = items.indexOf(document.activeElement);
      if (event.key === "ArrowDown") {
         event.preventDefault();
         items[(index + 1) % items.length].focus();
      } else if (event.key === "ArrowUp") {
         event.preventDefault();
         items[(index - 1 + items.length) % items.length].focus();
      } else if (event.key === "Escape") {
         event.stopPropagation();
         const opener = menuOpener;
         hideMenu();
         refocus(opener);
      }
   });
   document.addEventListener("pointerdown", (event) => {
      if (!menuEl.hidden && !menuEl.contains(event.target)) {
         hideMenu();
      }
   });
   window.addEventListener("blur", hideMenu);
   window.addEventListener("resize", hideMenu);
   shelvesEl.addEventListener("scroll", hideMenu);

   const SVG_NS = "http://www.w3.org/2000/svg";
   const PENCIL = "M11.2 2.3l2.5 2.5-7.9 7.9-3.1.6.6-3.1z M9.8 3.7l2.5 2.5";
   const CLOSE = "M4 4l8 8 M12 4l-8 8";
   const SLASH = "M3.5 12.5l9-9";
   const PLUS = "M8 3v10 M3 8h10";
   const PALETTE = "M8 2a6 6 0 1 0 0 12c1 0 1.5-.7 1.5-1.5 0-1 .8-1.5 1.5-1.5h1a2 2 0 0 0 2-2.5A6 6 0 0 0 8 2z";
   const DOTS = "M3.5 7.3a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4z M8 7.3a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4z M12.5 7.3a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4z";
   const SWATCHES = [
      ["", "No color"],
      ["red", "Red"],
      ["orange", "Orange"],
      ["yellow", "Yellow"],
      ["green", "Green"],
      ["blue", "Blue"],
      ["purple", "Purple"],
      ["gray", "Gray"],
   ];
   const ICONS = [
      ["file", "File", "M4 1.5h5l3 3v10H4z M9 1.5v3h3"],
      ["book", "Book", "M8 4.5C6.5 3.2 4.5 3 2.5 3v9c2 0 4 .2 5.5 1.5 1.5-1.3 3.5-1.5 5.5-1.5V3c-2 0-4 .2-5.5 1.5z M8 4.5v9"],
      ["code", "Code", "M5.5 4.5L2 8l3.5 3.5 M10.5 4.5L14 8l-3.5 3.5"],
      ["terminal", "Terminal", "M2 3h12v10H2z M4.5 6.5l2 2-2 2 M8 10.5h3"],
      ["beaker", "Beaker", "M6 1.5h4 M6.5 1.5v4.5L3 13a1 1 0 0 0 .9 1.5h8.2A1 1 0 0 0 13 13L9.5 6V1.5"],
      ["lightbulb", "Idea", "M6 11.5c-1.3-.9-2.2-2.3-2.2-4a4.2 4.2 0 0 1 8.4 0c0 1.7-.9 3.1-2.2 4v1.5H6z M6.5 14.5h3"],
      ["star", "Star", "M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"],
      ["folder", "Folder", "M1.5 4h4.5l1.5 1.5h7v7.5h-13z"],
   ];
   const TITLE_MAX = 120;
   const DESCRIPTION_MAX = 600;
   const SAVE_DELAY = 300;
   const DRAFT_MS = 3000;

   function loadDetails(raw) {
      if (!raw || typeof raw !== "object") {
         return null;
      }
      if (raw.kind === "card" && typeof raw.key === "string") {
         return { kind: "card", key: raw.key };
      }
      if (raw.kind === "lesson" && typeof raw.cardKey === "string" && typeof raw.name === "string") {
         return { kind: "lesson", cardKey: raw.cardKey, name: raw.name };
      }
      return null;
   }

   function svgIcon(d, size) {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("class", "glyph");
      svg.setAttribute("width", String(size));
      svg.setAttribute("height", String(size));
      svg.setAttribute("viewBox", "0 0 16 16");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      svg.append(path);
      return svg;
   }

   function glyphButton(d, className, title, onClick) {
      const node = button(className ? `icon ${className}` : "icon", "", title, onClick);
      node.append(svgIcon(d, 14));
      return node;
   }

   function iconMark(spec) {
      if (!spec) {
         return null;
      }
      const mark = el("span", "tile-icon");
      const drawn = iconPath(spec);
      const codicon = /^$(([a-z0-9-]+))$/.exec(spec);
      const url = model && model.icons ? model.icons[spec] : "";
      if (drawn) {
         mark.append(svgIcon(drawn, 16));
      } else if (codicon) {
         const glyph = el("span", `codicon codicon-${codicon[1]}`);
         glyph.setAttribute("aria-hidden", "true");
         mark.append(glyph);
      } else if (url) {
         const image = document.createElement("img");
         image.src = url;
         image.alt = "";
         mark.append(image);
      } else {
         return null;
      }
      return mark;
   }

   function iconPath(spec) {
      const found = ICONS.find(([name]) => spec === `$(${name})`);
      return found ? found[2] : "";
   }

   function swatchColor(name) {
      if (!name) {
         return "";
      }
      return name === "gray" ? "var(--vscode-descriptionForeground)" : `var(--vscode-charts-${name})`;
   }

   function normalizeText(text) {
      return text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
   }

   function detailsId(target) {
      return target.kind === "card" ? `card:${target.key}` : `lesson:${target.cardKey}:${target.name}`;
   }

   function isEditing(target) {
      return !!details && detailsId(details) === detailsId(target);
   }

   function detailsRef() {
      return details.kind === "card" ? { kind: "card", key: details.key } : { kind: "lesson", cardKey: details.cardKey, name: details.name };
   }

   function detailsSubject() {
      if (!details || !model || !model.inWorkspace) {
         return null;
      }
      const found = findCard(details.kind === "card" ? details.key : details.cardKey);
      if (!found) {
         return null;
      }
      if (details.kind === "card") {
         return { kind: "card", card: found.card, category: found.category, entity: found.card };
      }
      const lesson = found.card.lessons.find((candidate) => candidate.name === details.name);
      return lesson ? { kind: "lesson", card: found.card, category: found.category, lesson, entity: lesson } : null;
   }

   function refresh() {
      const scroll = shelvesEl.scrollTop;
      render();
      shelvesEl.scrollTop = scroll;
   }

   function openDetails(target) {
      flushDetails();
      if (!isEditing(target)) {
         drafts = {};
      }
      details = target;
      saveState();
      refresh();
      if (detailsParts) {
         detailsParts.title.focus();
         detailsParts.title.select();
      }
   }

   function closeDetails() {
      flushDetails();
      const target = details;
      details = null;
      drafts = {};
      saveState();
      refresh();
      if (target) {
         focusKept(target.kind === "card" ? `tile:${target.key}` : `lesson:${target.cardKey}:${target.name}`);
      }
   }

   function postDetails(patch) {
      if (details.kind === "card") {
         vscode.postMessage({ type: "cardDetails", card: details.key, patch });
      } else {
         vscode.postMessage({ type: "lessonDetails", card: details.cardKey, lesson: details.name, patch });
      }
   }

   function flushDetails() {
      clearTimeout(pendingTimer);
      pendingTimer = 0;
      const patch = pending;
      pending = {};
      const fields = Object.keys(patch);
      if (!fields.length || !details) {
         return;
      }
      for (const field of fields) {
         if (drafts[field]) {
            drafts[field].at = Date.now();
         }
      }
      postDetails(patch);
   }

   function editText(field, value) {
      const text = normalizeText(value);
      drafts[field] = { value: text, at: Date.now() };
      pending[field] = text;
      clearTimeout(pendingTimer);
      pendingTimer = setTimeout(flushDetails, SAVE_DELAY);
      overlayDrafts();
      refresh();
   }

   function setChoice(field, value, shown) {
      flushDetails();
      drafts[field] = { value: shown, at: Date.now() };
      postDetails({ [field]: value });
      overlayDrafts();
      refresh();
   }

   function modelValue(subject, field) {
      const { entity } = subject;
      switch (field) {
         case "title":
            return entity.title;
         case "description":
            return subject.kind === "card" ? entity.description : entity.detail;
         case "color":
            return entity.color;
         case "icon":
            return entity.icon;
         default:
            return subject.category ? subject.category.name : "";
      }
   }

   function settleDrafts() {
      const subject = detailsSubject();
      if (!subject) {
         return;
      }
      for (const field of Object.keys(drafts)) {
         const draft = drafts[field];
         if (Date.now() - draft.at >= DRAFT_MS || modelValue(subject, field) === draft.value) {
            delete drafts[field];
         }
      }
   }

   function overlayDrafts() {
      const subject = detailsSubject();
      if (!subject) {
         return;
      }
      const { entity } = subject;
      if (drafts.title) {
         entity.title = drafts.title.value;
         entity.label = entity.title || entity.fileName;
      }
      if (drafts.description) {
         if (subject.kind === "card") {
            entity.description = drafts.description.value;
         } else {
            entity.detail = drafts.description.value;
         }
      }
      if (drafts.color) {
         entity.color = drafts.color.value;
      }
      if (drafts.icon) {
         entity.icon = drafts.icon.value;
      }
   }

   function renderDetails() {
      const subject = detailsSubject();
      if (!subject) {
         if (details && model && model.inWorkspace) {
            clearTimeout(pendingTimer);
            pendingTimer = 0;
            pending = {};
            drafts = {};
            details = null;
            saveState();
         }
         detailsEl.hidden = true;
         detailsEl.replaceChildren();
         detailsBuilt = "";
         detailsParts = null;
         return;
      }
      const id = detailsId(details);
      if (detailsBuilt !== id) {
         buildDetails(subject);
         detailsBuilt = id;
      }
      syncDetails(subject);
      detailsEl.hidden = false;
   }

   function detailsGroup(label) {
      const box = el("div", "details-field");
      const row = el("div", "details-row");
      const note = el("p", "details-note");
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", label);
      box.append(el("span", "details-label", label), row, note);
      return { box, row, note };
   }

   function textField(tag, id, label, max, field) {
      const box = el("div", "details-field");
      const caption = el("label", "details-label", label);
      const input = el(tag, "details-input");
      caption.htmlFor = id;
      input.id = id;
      input.maxLength = max;
      input.spellcheck = false;
      if (tag === "textarea") {
         input.rows = 3;
      } else {
         input.type = "text";
      }
      input.addEventListener("input", () => editText(field, input.value));
      input.addEventListener("blur", flushDetails);
      input.addEventListener("keydown", (event) => {
         if (event.key === "Enter") {
            event.preventDefault();
            flushDetails();
         }
      });
      box.append(caption, input);
      return { box, input };
   }

   function buildDetails(subject) {
      const isCard = subject.kind === "card";
      const head = el("header", "details-head");
      const heading = el("div", "details-heading");
      const file = el("span", "details-file");
      heading.append(el("span", "details-kind", isCard ? "Module" : "Item"), file);
      head.append(heading, glyphButton(CLOSE, "", "Close details", closeDetails));

      const body = el("div", "details-body");
      const title = textField("input", "details-title", "Title", TITLE_MAX, "title");
      const description = textField("textarea", "details-description", "Description", DESCRIPTION_MAX, "description");
      const colors = detailsGroup("Color");
      const deps = detailsGroup("Builds on");
      const parts = { file, title: title.input, description: description.input, colors, deps };
      body.append(title.box, description.box);

      if (isCard) {
         const box = el("div", "details-field");
         const caption = el("label", "details-label", "Category");
         const select = el("select", "details-input");
         caption.htmlFor = "details-category";
         select.id = "details-category";
         select.addEventListener("change", () => setChoice("category", select.value, select.value));
         box.append(caption, select);
         body.append(box);
         parts.category = select;
      }
      body.append(colors.box);
      if (isCard) {
         parts.icons = detailsGroup("Icon");
         body.append(parts.icons.box);
      }
      deps.row.classList.add("chips");
      body.append(deps.box);

      const foot = el("footer", "details-foot");
      const removeTitle = isCard ? "Remove Module from Library" : "Remove Item from Library";
      foot.append(
         el("span", "details-saved", "Saved as you type"),
         button("btn", "Open file", "", () => act("open", detailsRef())),
         button("btn danger", "Remove", removeTitle, () => act(isCard ? "removeCard" : "removeLesson", detailsRef())),
      );

      detailsEl.setAttribute("aria-label", isCard ? "Module details" : "Item details");
      detailsEl.replaceChildren(head, body, foot);
      detailsParts = parts;
   }

   function syncText(input, value) {
      if (document.activeElement !== input && input.value !== value) {
         input.value = value;
      }
   }

   function fill(container, nodes) {
      const focused = container.contains(document.activeElement) ? document.activeElement.dataset.id : "";
      container.replaceChildren(...nodes);
      if (focused) {
         const again = nodes.find((node) => node.dataset.id === focused);
         if (again) {
            again.focus();
         }
      }
   }

   function setNote(note, text) {
      note.textContent = text;
      note.hidden = !text;
   }

   function syncDetails(subject) {
      const parts = detailsParts;
      const { entity } = subject;
      const isCard = subject.kind === "card";
      parts.file.textContent = isCard ? entity.fileName : entity.name;
      syncText(parts.title, entity.title);
      syncText(parts.description, isCard ? entity.description : entity.detail);
      if (isCard) {
         syncCategories(parts.category, subject);
         fill(
            parts.icons.row,
            iconNodes(
               entity,
               (name, spec) => setChoice("icon", name, spec),
               () => {
                  flushDetails();
                  act("setIcon", detailsRef());
               },
            ),
         );
         setNote(parts.icons.note, entity.icon && !iconPath(entity.icon) ? `Current icon: ${entity.icon}` : "");
      }
      const custom = entity.color && !SWATCHES.some(([name]) => swatchColor(name) === entity.color);
      fill(parts.colors.row, swatchNodes(entity, (name, css) => setChoice("color", name, css)));
      setNote(parts.colors.note, custom ? "A custom theme color is set. Pick a swatch to replace it." : "");
      const dependencies = dependencyNodes(subject);
      fill(parts.deps.row, dependencies.nodes);
      setNote(parts.deps.note, dependencies.note);
   }

   function syncCategories(select, subject) {
      const names = ["", ...model.categories.map((category) => category.name)];
      const listed = [...select.options].map((entry) => entry.value);
      if (names.join("\n") !== listed.join("\n")) {
         const options = names.map((name) => {
            const entry = el("option", "", name || "No category");
            entry.value = name;
            return entry;
         });
         select.replaceChildren(...options);
      }
      const current = subject.category ? subject.category.name : "";
      select.value = drafts.category ? drafts.category.value : current;
   }

   function swatchNodes(entity, pick) {
      return SWATCHES.map(([name, label]) => {
         const css = swatchColor(name);
         const node = el("button", name ? "details-swatch" : "details-swatch none");
         node.type = "button";
         node.dataset.id = `color:${name}`;
         node.title = label;
         node.setAttribute("aria-label", label);
         node.setAttribute("aria-pressed", String(entity.color === css));
         if (css) {
            node.style.setProperty("--accent", css);
         } else {
            node.append(svgIcon(SLASH, 14));
         }
         node.addEventListener("click", () => pick(name, css));
         return node;
      });
   }

   function iconNodes(card, pick, pickAny) {
      const nodes = ICONS.map(([name, label, d]) => {
         const spec = `$(${name})`;
         const on = card.icon === spec;
         const node = el("button", "details-icon");
         node.type = "button";
         node.dataset.id = `icon:${name}`;
         node.title = on ? `${label}. Click to remove the icon` : label;
         node.setAttribute("aria-label", label);
         node.setAttribute("aria-pressed", String(on));
         node.append(svgIcon(d, 16));
         node.addEventListener("click", () => pick(on ? "" : name, on ? "" : spec));
         return node;
      });
      const all = el("button", "details-icon details-icon-all", "All...");
      all.type = "button";
      all.dataset.id = "icon:all";
      all.title = "Pick from every icon of the icon theme";
      all.setAttribute("aria-pressed", String(!!card.icon && !iconPath(card.icon)));
      all.addEventListener("click", pickAny);
      nodes.push(all);
      return nodes;
   }

   function dependentsOf(own, entries) {
      const found = new Set();
      let grew = true;
      while (grew) {
         grew = false;
         for (const entry of entries) {
            if (entry.key !== own && !found.has(entry.key) && entry.dependsOn.some((key) => key === own || found.has(key))) {
               found.add(entry.key);
               grew = true;
            }
         }
      }
      return found;
   }

   function dependencyNodes(subject) {
      const isCard = subject.kind === "card";
      const { entity } = subject;
      const own = isCard ? entity.key : entity.name;
      const entries = isCard
         ? allShelves().flatMap((shelf) => shelf.cards.map((card) => ({ key: card.key, label: card.label, dependsOn: card.dependsOn })))
         : subject.card.lessons.map((lesson) => ({ key: lesson.name, label: lesson.label, dependsOn: lesson.dependsOn }));
      const others = entries.filter((entry) => entry.key !== own);
      const known = new Set(others.map((entry) => entry.key));
      const missing = entity.dependsOn.filter((key) => key !== own && !known.has(key)).map((key) => ({ key, label: `${key} (missing)`, dependsOn: [] }));
      const dependents = dependentsOf(own, entries);
      const toggle = (key, on) => {
         flushDetails();
         const type = isCard ? (on ? "unlink" : "link") : on ? "lessonUnlink" : "lessonLink";
         if (isCard) {
            vscode.postMessage({ type, prerequisite: key, card: own });
         } else {
            vscode.postMessage({ type, card: subject.card.key, prerequisite: key, lesson: own });
         }
         entity.dependsOn = on ? entity.dependsOn.filter((other) => other !== key) : [...entity.dependsOn, key];
         refresh();
      };
      const nodes = [...others, ...missing].map((entry) => {
         const on = entity.dependsOn.includes(entry.key);
         const node = chip(entry.label, on, "", () => toggle(entry.key, on));
         node.type = "button";
         node.dataset.id = `dep:${entry.key}`;
         if (!on && dependents.has(entry.key)) {
            node.disabled = true;
            node.title = `${entry.label} already builds on ${entity.label}, so this would make a loop`;
         }
         return node;
      });
      if (!nodes.length) {
         return { nodes, note: isCard ? "There is no other module to build on yet." : "This module has no other items to build on yet." };
      }
      const labels = [...others, ...missing].filter((entry) => entity.dependsOn.includes(entry.key)).map((entry) => entry.label);
      return { nodes, note: labels.length ? `Learn first: ${labels.join(", ")}` : "Nothing has to come first" };
   }

   // ---------- what the graph page (graph.js) gets to use ----------

   const app = {
      el,
      button,
      notice,
      plural,
      colorOf,
      cardMatches,
      cardMenu,
      showMenu,
      model: () => model,
      cardStyle: () => styleSelect.value,
      searchTerms: () => terms(queries.shelves),
      // Every card that passes the filters, with its category.
      entries() {
         const list = [];
         for (const shelf of allShelves()) {
            for (const card of shelf.cards) {
               if (cardPasses(card, shelf.category)) {
                  list.push({ card, category: shelf.category });
               }
            }
         }
         return list;
      },
      setCount(text) {
         countEl.textContent = text;
      },
      openCard: openCardPage,
      post: (message) => vscode.postMessage(message),
      graphView: () => graphView,
      setGraphView(next) {
         graphView = { x: next.x, y: next.y, k: next.k };
         saveState();
      },
   };

   // ---------- toolbar and keys ----------

   const queryKey = () => (view.page === "card" ? "card" : "shelves");

   search.addEventListener("input", () => {
      queries[queryKey()] = search.value;
      saveState();
      render();
   });
   search.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && search.value) {
         event.stopPropagation();
         queries[queryKey()] = "";
         saveState();
         render();
      }
   });
   document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") {
         return;
      }
      if (appearance) {
         closeAppearance(true);
      } else if (details) {
         closeDetails();
      } else if (view.page === "card") {
         backToShelves();
      }
   });
   document.getElementById("page-shelves").addEventListener("click", () => showHome("shelves"));
   document.getElementById("page-graph").addEventListener("click", () => showHome("graph"));
   document.getElementById("new-card").addEventListener("click", () => {
      if (model && model.inWorkspace && view.page === "shelves") {
         startCreating(UNCATEGORIZED);
      } else {
         vscode.postMessage({ type: "newCard" });
      }
   });
   document.getElementById("new-category").addEventListener("click", () => vscode.postMessage({ type: "newCategory" }));
   document.getElementById("open-text").addEventListener("click", () => vscode.postMessage({ type: "openText" }));
   document.getElementById("background").addEventListener("click", () => vscode.postMessage({ type: "background" }));

   // ---------- card style ----------

   const CARD_STYLES = ["classic", "reveal", "cover"];
   const styleSelect = document.getElementById("card-style");

   function applyCardStyle(style) {
      const chosen = CARD_STYLES.includes(style) ? style : "classic";
      for (const known of CARD_STYLES) {
         document.body.classList.toggle(`cards-${known}`, known === chosen);
      }
      styleSelect.value = chosen;
   }

   styleSelect.addEventListener("change", () => {
      applyCardStyle(styleSelect.value);
      if (view.page === "graph") {
         window.ShelfGraph.requestFit();
         render();
      }
      vscode.postMessage({ type: "cardStyle", style: styleSelect.value });
   });
   applyCardStyle("classic");

   // ---------- background ----------

   function applyBackground(background) {
      const body = document.body;
      const image = background && typeof background.image === "string" ? background.image : "";
      body.classList.remove("bg-cover", "bg-contain", "bg-tile");
      body.classList.toggle("has-bg", image !== "");
      if (!image) {
         body.style.removeProperty("--bg-image");
         body.style.removeProperty("--bg-dim");
         return;
      }
      const dim = Math.min(1, Math.max(0, Number(background.dim) || 0));
      body.style.setProperty("--bg-image", `url("${image.replace(/["\\\s]/g, encodeURIComponent)}")`);
      body.style.setProperty("--bg-dim", `${Math.round(dim * 100)}%`);
      body.classList.add(["cover", "contain", "tile"].includes(background.fit) ? `bg-${background.fit}` : "bg-cover");
   }

   window.addEventListener("message", (event) => {
      const data = event.data;
      if (!data) {
         return;
      }
      if (data.type === "model") {
         model = data.model;
         settleQuick();
         overlayQuick();
         settleDrafts();
         overlayDrafts();
         applyBackground(model.background);
         applyCardStyle(model.cardStyle);
         if (dragging) {
            deferred = true;
            return;
         }
         refresh();
         openAwaited();
      } else if (data.type === "created" && typeof data.key === "string") {
         created(data);
      } else if (data.type === "createFailed" && typeof data.reason === "string") {
         createFailed(data);
      }
   });

   vscode.postMessage({ type: "ready" });
})();
