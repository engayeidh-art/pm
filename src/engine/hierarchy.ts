import { ComponentItem, ComponentTypeDef, Project, SystemItem } from '../types';

/**
 * Dynamic, zero-hardcoding 4-level electrical hierarchy builder:
 * Project → System → Panel → Circuit → { cables[], devices[] }
 *
 * Reads all systems, panels, circuits, cables, and devices directly from project data
 * (works seamlessly for ELEC-V2 with 968+ items or any custom electrical project).
 */

export type SemanticRole = 'panel' | 'circuit' | 'cable' | 'device' | 'bulk';

export interface CircuitHierarchyGroup {
  id: string; // Stable key for collapse state (e.g. `ckt:${systemId}:${panelKey}:${circuitCode}`)
  code: string;
  name: string;
  loopComponent: ComponentItem | null; // Explicit loop component if present
  cables: ComponentItem[];
  devices: ComponentItem[];
  totalComponents: number;
  totalTests: number;
  passedTests: number;
  attentionCount: number;
}

export interface PanelHierarchyGroup {
  id: string; // Stable key for collapse state (e.g. `pnl:${systemId}:${panelKey}`)
  code: string;
  name: string;
  panelComponent: ComponentItem | null; // Explicit panel component if present
  circuits: CircuitHierarchyGroup[];
  directCables: ComponentItem[]; // Fallback when no circuit exists (still grouped inside default circuit)
  directDevices: ComponentItem[];
  totalComponents: number;
  totalTests: number;
  passedTests: number;
  attentionCount: number;
}

export interface SystemHierarchyTree {
  systemId: string;
  panels: PanelHierarchyGroup[];
  bulkItems: ComponentItem[];
  allCollapsibleIds: string[]; // Panel IDs + Circuit IDs for "طي الكل / فتح الكل"
}

const PANEL_REGEX =
  /(^|[\s\-_/])(db|mdb|smdb|lcp|cbs|mcc|pnl|panel|board|swgr|switchgear|rmu|dist|ats|ups|lv|mv)([\s\-_/\d]|$)|لوح[ةه]|موزع|توزيع/i;
const CABLE_REGEX =
  /(^|[\s\-_/])(cbl|cab|cable|wire|fdr|feeder|xlpe|pvc|arm|armoured|lead|conduit)([\s\-_/\d]|$)|كيبل|كابل|كابلات|سلك|تغذي[ةه]/i;
const CIRCUIT_REGEX =
  /(^|[\s\-_/])(cir|ckt|circuit|loop|lp|dali|zone|zn)([\s\-_/\d]|$)|دائر[ةه]|لوب/i;
const BULK_REGEX =
  /(^|[\s\-_/])(bulk|tray|ladder|trunking|qty|conduit)([\s\-_/\d]|$)|كمي[ةه]|حامل|تري/i;

/**
 * Infers the best matching ComponentTypeDef from an item's code and name
 * when the Excel Type column is missing or blank.
 */
export function inferComponentTypeFromText(
  code: string,
  name: string,
  types: ComponentTypeDef[]
): { typeDef: ComponentTypeDef; inferred: boolean; confidence: 'high' | 'fallback' } {
  const combined = `${code} ${name}`.trim();

  const findByRole = (role: SemanticRole): ComponentTypeDef | undefined => {
    if (role === 'bulk') {
      return types.find((t) => t.isBulk || t.id === 'bulk' || t.icon === 'bulk');
    }
    if (role === 'panel') {
      return types.find(
        (t) =>
          t.id === 'panel' ||
          t.icon === 'panel' ||
          t.aliases.some((a) => ['panel', 'لوحة', 'db', 'lcp'].includes(a.toLowerCase()))
      );
    }
    if (role === 'cable') {
      return types.find(
        (t) =>
          t.id === 'cable' ||
          t.icon === 'cable' ||
          t.aliases.some((a) => ['cable', 'كيبل', 'كابل'].includes(a.toLowerCase()))
      );
    }
    if (role === 'circuit') {
      return types.find(
        (t) =>
          t.id === 'loop' ||
          t.icon === 'loop' ||
          t.aliases.some((a) => ['loop', 'circuit', 'لوب', 'دائرة'].includes(a.toLowerCase()))
      );
    }
    return types.find(
      (t) =>
        t.id === 'device' ||
        t.icon === 'device' ||
        t.aliases.some((a) => ['device', 'جهاز', 'معدة'].includes(a.toLowerCase()))
    );
  };

  // Order matters: cable before panel because "CBL-LCP-01" contains both CBL and LCP!
  if (combined) {
    if (BULK_REGEX.test(combined)) {
      const bulk = findByRole('bulk');
      if (bulk) return { typeDef: bulk, inferred: true, confidence: 'high' };
    }
    if (CABLE_REGEX.test(combined)) {
      const cable = findByRole('cable');
      if (cable) return { typeDef: cable, inferred: true, confidence: 'high' };
    }
    if (CIRCUIT_REGEX.test(combined)) {
      const loop = findByRole('circuit');
      if (loop) return { typeDef: loop, inferred: true, confidence: 'high' };
    }
    if (PANEL_REGEX.test(combined)) {
      const panel = findByRole('panel');
      if (panel) return { typeDef: panel, inferred: true, confidence: 'high' };
    }
  }

  const device = findByRole('device') ?? types[0];
  return { typeDef: device, inferred: true, confidence: 'fallback' };
}

/**
 * Classifies an existing component into one of the 5 semantic hierarchy roles
 * without ever hardcoding system names.
 */
export function resolveSemanticRole(
  comp: ComponentItem,
  typeMap: Map<string, ComponentTypeDef>
): SemanticRole {
  const def = typeMap.get(comp.typeId);
  if (def?.isBulk || comp.typeId === 'bulk' || def?.icon === 'bulk') return 'bulk';
  if (comp.typeId === 'panel' || def?.icon === 'panel') return 'panel';
  if (comp.typeId === 'cable' || def?.icon === 'cable') return 'cable';
  if (comp.typeId === 'loop' || def?.icon === 'loop') return 'circuit';
  if (comp.typeId === 'device' || def?.icon === 'device') return 'device';

  // Fallback for custom user-created types based on aliases/name/code
  const text = `${def?.name ?? ''} ${(def?.aliases ?? []).join(' ')} ${comp.code} ${comp.name}`;
  if (CABLE_REGEX.test(text)) return 'cable';
  if (CIRCUIT_REGEX.test(text)) return 'circuit';
  if (PANEL_REGEX.test(text)) return 'panel';
  return 'device';
}

function summarizeComponents(comps: ComponentItem[]) {
  let totalTests = 0;
  let passedTests = 0;
  let attentionCount = 0;
  for (const c of comps) {
    for (const t of c.tests) {
      totalTests += 1;
      if (t.status === 'passed') passedTests += 1;
      if (
        t.status === 'failed' ||
        t.status === 'retest' ||
        t.reviewCode === 'C' ||
        t.reviewCode === 'D'
      ) {
        attentionCount += 1;
      }
    }
  }
  return { totalTests, passedTests, attentionCount };
}

/**
 * Builds the exact 4-level hierarchy for a system:
 * System → Panel → Circuit → (الكيبل + الأجهزة)
 *
 * Guarantees ZERO dropped components:
 * - Explicit panels become Panel nodes.
 * - Components with parentCode/parentId pointing to a panel (or via a loop under a panel) attach to that panel.
 * - Components without an explicit panel group cleanly into a derived panel group (using parentCode if present,
 *   or a general panel group for that system).
 * - Inside every panel, components are grouped into Circuits (by explicit loop component, or comp.loopId,
 *   or derived circuit group), and every Circuit exposes two fixed sections: `cables` and `devices`.
 */
export function buildSystemHierarchy(project: Project, system: SystemItem): SystemHierarchyTree {
  const typeMap = new Map(project.setup.types.map((t) => [t.id, t]));
  const compById = new Map(system.components.map((c) => [c.id, c]));
  const compByCode = new Map(system.components.map((c) => [c.code.trim().toUpperCase(), c]));

  const bulkItems: ComponentItem[] = [];
  const explicitPanels: ComponentItem[] = [];
  const explicitLoops: ComponentItem[] = [];
  const regularItems: ComponentItem[] = [];

  for (const comp of system.components) {
    const role = resolveSemanticRole(comp, typeMap);
    if (role === 'bulk') {
      bulkItems.push(comp);
    } else if (role === 'panel') {
      explicitPanels.push(comp);
    } else if (role === 'circuit') {
      explicitLoops.push(comp);
    } else {
      regularItems.push(comp);
    }
  }

  // Helper: climb parent chain safely to find ancestor Panel or Loop
  const findAncestorByRole = (
    comp: ComponentItem,
    targetRole: 'panel' | 'circuit'
  ): ComponentItem | null => {
    const visited = new Set<string>([comp.id]);
    let curr: ComponentItem | undefined = comp;
    while (curr) {
      let parent: ComponentItem | undefined;
      if (curr.parentId && compById.has(curr.parentId)) {
        parent = compById.get(curr.parentId);
      } else if (curr.parentCode) {
        parent = compByCode.get(curr.parentCode.trim().toUpperCase());
      }
      if (!parent || visited.has(parent.id)) break;
      visited.add(parent.id);
      if (resolveSemanticRole(parent, typeMap) === targetRole) {
        return parent;
      }
      curr = parent;
    }
    return null;
  };

  interface MutableCircuit {
    key: string;
    code: string;
    name: string;
    loopComponent: ComponentItem | null;
    cables: ComponentItem[];
    devices: ComponentItem[];
  }

  interface MutablePanel {
    key: string;
    code: string;
    name: string;
    panelComponent: ComponentItem | null;
    circuits: Map<string, MutableCircuit>;
  }

  const panelMap = new Map<string, MutablePanel>();

  const ensurePanel = (
    key: string,
    code: string,
    name: string,
    panelComponent: ComponentItem | null
  ): MutablePanel => {
    let bucket = panelMap.get(key);
    if (!bucket) {
      bucket = {
        key,
        code,
        name,
        panelComponent,
        circuits: new Map(),
      };
      panelMap.set(key, bucket);
    } else if (panelComponent && !bucket.panelComponent) {
      bucket.panelComponent = panelComponent;
      bucket.code = panelComponent.code;
      bucket.name = panelComponent.name;
    }
    return bucket;
  };

  const ensureCircuit = (
    panel: MutablePanel,
    circuitKey: string,
    code: string,
    name: string,
    loopComponent: ComponentItem | null
  ): MutableCircuit => {
    let ckt = panel.circuits.get(circuitKey);
    if (!ckt) {
      ckt = {
        key: circuitKey,
        code,
        name,
        loopComponent,
        cables: [],
        devices: [],
      };
      panel.circuits.set(circuitKey, ckt);
    } else if (loopComponent && !ckt.loopComponent) {
      ckt.loopComponent = loopComponent;
      ckt.code = loopComponent.code;
      ckt.name = loopComponent.name;
    }
    return ckt;
  };

  // 1. Seed explicit panels first (preserving order)
  for (const pnl of explicitPanels) {
    ensurePanel(pnl.id, pnl.code, pnl.name, pnl);
  }

  const resolvePanelForItem = (comp: ComponentItem): MutablePanel => {
    const ancestorPanel = findAncestorByRole(comp, 'panel');
    if (ancestorPanel) {
      return ensurePanel(ancestorPanel.id, ancestorPanel.code, ancestorPanel.name, ancestorPanel);
    }
    // If parentCode looks like a panel name not yet registered as a row
    if (comp.parentCode && !compByCode.has(comp.parentCode.trim().toUpperCase())) {
      const pCode = comp.parentCode.trim();
      return ensurePanel(`virtual_pnl_${pCode.toUpperCase()}`, pCode, `لوحة ${pCode}`, null);
    }
    // If the system has exactly 1 explicit panel, attach orphan items to it cleanly
    if (explicitPanels.length === 1) {
      const onlyPnl = explicitPanels[0];
      return ensurePanel(onlyPnl.id, onlyPnl.code, onlyPnl.name, onlyPnl);
    }
    // Otherwise create a clean system-level panel bucket
    return ensurePanel(
      `virtual_pnl_${system.id}_general`,
      `${system.code}-GENERAL`,
      `دوائر وعناصر ${system.code}`,
      null
    );
  };

  // 2. Seed explicit loop/circuit items under their respective panels
  const loopCompToPanelKey = new Map<string, { panelKey: string; circuitKey: string }>();
  for (const loopComp of explicitLoops) {
    const pnl = resolvePanelForItem(loopComp);
    const circuitCode = (loopComp.loopId || loopComp.code).trim();
    const circuitKey = circuitCode.toUpperCase();
    ensureCircuit(pnl, circuitKey, loopComp.code, loopComp.name, loopComp);
    loopCompToPanelKey.set(loopComp.id, { panelKey: pnl.key, circuitKey });
    loopCompToPanelKey.set(loopComp.code.trim().toUpperCase(), { panelKey: pnl.key, circuitKey });
    if (loopComp.loopId) {
      loopCompToPanelKey.set(loopComp.loopId.trim().toUpperCase(), { panelKey: pnl.key, circuitKey });
    }
  }

  // 3. Place every cable and device into its Panel → Circuit → (الكيبل | الأجهزة)
  for (const comp of regularItems) {
    const role = resolveSemanticRole(comp, typeMap);
    const ancestorLoop = findAncestorByRole(comp, 'circuit');
    const explicitLoopId = comp.loopId?.trim();

    let pnl: MutablePanel;
    let ckt: MutableCircuit;

    if (ancestorLoop && loopCompToPanelKey.has(ancestorLoop.id)) {
      const loc = loopCompToPanelKey.get(ancestorLoop.id)!;
      pnl = panelMap.get(loc.panelKey)!;
      ckt = pnl.circuits.get(loc.circuitKey)!;
    } else if (explicitLoopId && loopCompToPanelKey.has(explicitLoopId.toUpperCase())) {
      const loc = loopCompToPanelKey.get(explicitLoopId.toUpperCase())!;
      pnl = panelMap.get(loc.panelKey)!;
      ckt = pnl.circuits.get(loc.circuitKey)!;
    } else {
      pnl = resolvePanelForItem(comp);
      if (explicitLoopId) {
        const cKey = explicitLoopId.toUpperCase();
        ckt = ensureCircuit(pnl, cKey, explicitLoopId, `دائرة ${explicitLoopId}`, null);
      } else {
        // Group items under the panel's primary circuit when no explicit circuit/loop is tagged
        const defaultCode = `دائرة ${pnl.code}`;
        ckt = ensureCircuit(pnl, '__DEFAULT_CIRCUIT__', defaultCode, 'الدائرة الرئيسية', null);
      }
    }

    if (role === 'cable') {
      ckt.cables.push(comp);
    } else {
      ckt.devices.push(comp);
    }
  }

  // 4. Finalize immutable PanelHierarchyGroup[] with accurate rollup stats
  const allCollapsibleIds: string[] = [];
  const panels: PanelHierarchyGroup[] = [];

  for (const rawPanel of panelMap.values()) {
    const panelDomId = `pnl:${system.id}:${rawPanel.key}`;
    allCollapsibleIds.push(panelDomId);

    const circuits: CircuitHierarchyGroup[] = [];
    const panelAllComps: ComponentItem[] = [];
    if (rawPanel.panelComponent) panelAllComps.push(rawPanel.panelComponent);

    for (const rawCkt of rawPanel.circuits.values()) {
      const cktDomId = `ckt:${system.id}:${rawPanel.key}:${rawCkt.key}`;
      allCollapsibleIds.push(cktDomId);

      const cktComps: ComponentItem[] = [
        ...(rawCkt.loopComponent ? [rawCkt.loopComponent] : []),
        ...rawCkt.cables,
        ...rawCkt.devices,
      ];
      panelAllComps.push(...cktComps);
      const stats = summarizeComponents(cktComps);

      circuits.push({
        id: cktDomId,
        code: rawCkt.code,
        name: rawCkt.name,
        loopComponent: rawCkt.loopComponent,
        cables: rawCkt.cables,
        devices: rawCkt.devices,
        totalComponents: cktComps.length,
        totalTests: stats.totalTests,
        passedTests: stats.passedTests,
        attentionCount: stats.attentionCount,
      });
    }

    const panelStats = summarizeComponents(panelAllComps);
    panels.push({
      id: panelDomId,
      code: rawPanel.code,
      name: rawPanel.name,
      panelComponent: rawPanel.panelComponent,
      circuits,
      directCables: [],
      directDevices: [],
      totalComponents: panelAllComps.length,
      totalTests: panelStats.totalTests,
      passedTests: panelStats.passedTests,
      attentionCount: panelStats.attentionCount,
    });
  }

  return {
    systemId: system.id,
    panels,
    bulkItems,
    allCollapsibleIds,
  };
}
