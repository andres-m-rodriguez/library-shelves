export interface GraphLesson {
   id: string;
   label: string;
   folder: string;
   dependsOn: string[];
}

export interface GraphNode {
   id: string;
   label: string;
   folder: string;
   layer: number;
   row: number;
   missing: boolean;
}

export interface GraphEdge {
   from: string;
   to: string;
   cyclic: boolean;
}

export interface GraphLane {
   folder: string;
   top: number;
   rows: number;
}

export interface GraphLayout {
   nodes: GraphNode[];
   edges: GraphEdge[];
   lanes: GraphLane[];
   layers: number;
   rows: number;
}

type Visit = "visiting" | "done";

export function findCycle(dependencies: Map<string, string[]>, start: string): string[] | undefined {
   const seen = new Set<string>();
   const walk = (id: string, trail: string[]): string[] | undefined => {
      for (const dependency of dependencies.get(id) ?? []) {
         if (dependency === start) {
            return [...trail, dependency];
         }
         if (seen.has(dependency)) {
            continue;
         }
         seen.add(dependency);
         const found = walk(dependency, [...trail, dependency]);
         if (found) {
            return found;
         }
      }
      return undefined;
   };
   return walk(start, [start]);
}

export function layoutGraph(lessons: GraphLesson[]): GraphLayout {
   const known = new Map<string, GraphLesson>();
   for (const lesson of lessons) {
      if (!known.has(lesson.id)) {
         known.set(lesson.id, lesson);
      }
   }
   const missing: GraphLesson[] = [];
   for (const lesson of known.values()) {
      for (const dependency of lesson.dependsOn) {
         const alreadyAdded = missing.some((m) => m.id === dependency);
         if (!known.has(dependency) && !alreadyAdded) {
            missing.push({ id: dependency, label: dependency, folder: "", dependsOn: [] });
         }
      }
   }
   const missingIds = new Set(missing.map((m) => m.id));
   const all = [...known.values(), ...missing];

   const edges: GraphEdge[] = [];
   const depth = new Map<string, number>();
   const state = new Map<string, Visit>();
   const depthOf = (lesson: GraphLesson): number => {
      state.set(lesson.id, "visiting");
      let deepest = 0;
      for (const dependency of new Set(lesson.dependsOn)) {
         const visit = state.get(dependency);
         if (visit === "visiting") {
            edges.push({ from: dependency, to: lesson.id, cyclic: true });
            continue;
         }
         edges.push({ from: dependency, to: lesson.id, cyclic: false });
         const target = known.get(dependency);
         const targetDepth = target === undefined ? 0 : depth.get(dependency) ?? depthOf(target);
         deepest = Math.max(deepest, targetDepth + 1);
      }
      state.set(lesson.id, "done");
      depth.set(lesson.id, deepest);
      return deepest;
   };
   for (const lesson of all) {
      if (!depth.has(lesson.id)) {
         depthOf(lesson);
      }
   }

   const folders: string[] = [""];
   for (const lesson of all) {
      if (!folders.includes(lesson.folder)) {
         folders.push(lesson.folder);
      }
   }
   const nodes: GraphNode[] = [];
   const lanes: GraphLane[] = [];
   let top = 0;
   for (const folder of folders) {
      const inLane = all.filter((lesson) => lesson.folder === folder);
      if (!inLane.length) {
         continue;
      }
      const usedPerLayer = new Map<number, number>();
      for (const lesson of inLane) {
         const layer = depth.get(lesson.id) ?? 0;
         const used = usedPerLayer.get(layer) ?? 0;
         usedPerLayer.set(layer, used + 1);
         nodes.push({ id: lesson.id, label: lesson.label, folder, layer, row: top + used, missing: missingIds.has(lesson.id) });
      }
      const rows = Math.max(1, ...usedPerLayer.values());
      lanes.push({ folder, top, rows });
      top += rows;
   }

   const layers = nodes.reduce((most, node) => Math.max(most, node.layer + 1), 0);
   return { nodes, edges, lanes, layers, rows: top };
}
