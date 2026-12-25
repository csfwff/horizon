// Trunk collision index for trees and large shrubs. Trees are generated in
// worldBuilder, so this module is independent of sites.ts (which only knows
// authored landmarks) and can expose a sparse lookup for the physics step.

export interface TreeCollider {
  x: number;
  z: number;
  radius: number;
  baseY: number;
  top: number;
}

const CELL = 8;
const colliders: TreeCollider[] = [];
let index: Map<number, TreeCollider[]> | null = null;

function cellKey(cx: number, cz: number): number {
  // Coordinates can be negative; bias to keep keys stable and compact.
  return (cx + 512) * 2048 + (cz + 512);
}

export function clearTreeColliders(): void {
  colliders.length = 0;
  index = null;
}

export function registerTreeCollider(
  x: number, z: number, radius: number, baseY: number, top: number,
): void {
  colliders.push({ x, z, radius, baseY, top });
  // Most trees are registered before the first physics step, so the index is
  // rebuilt lazily on first use. Invalidating here also keeps rebuilds correct
  // if the world is constructed more than once in the same page.
  index = null;
}

function ensureIndex(): Map<number, TreeCollider[]> {
  if (index) return index;
  const next = new Map<number, TreeCollider[]>();
  for (const collider of colliders) {
    const key = cellKey(Math.floor(collider.x / CELL), Math.floor(collider.z / CELL));
    const list = next.get(key);
    if (list) list.push(collider);
    else next.set(key, [collider]);
  }
  index = next;
  return next;
}

export function treeColliderCount(): number {
  return colliders.length;
}

/** Development-only inspection helper for the collision smoke test. */
export function treeColliderSnapshot(limit = 4): TreeCollider[] {
  return colliders.slice(0, limit);
}

/**
 * Visit every trunk whose cell intersects the query square. `range` should
 * cover the car half-diagonal plus the largest trunk radius; callers then do
 * the exact OBB-vs-circle test.
 */
export function forEachTreeColliderNear(
  x: number,
  z: number,
  range: number,
  visit: (collider: TreeCollider) => void,
): void {
  if (colliders.length === 0) return;
  const grid = ensureIndex();
  const x0 = Math.floor((x - range) / CELL);
  const x1 = Math.floor((x + range) / CELL);
  const z0 = Math.floor((z - range) / CELL);
  const z1 = Math.floor((z + range) / CELL);
  for (let cz = z0; cz <= z1; cz++) {
    for (let cx = x0; cx <= x1; cx++) {
      const list = grid.get(cellKey(cx, cz));
      if (!list) continue;
      for (let i = 0; i < list.length; i++) visit(list[i]);
    }
  }
}
