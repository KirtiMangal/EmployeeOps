/**
 * Pure hierarchy cycle detection.
 * Returns true if setting `nodeId`'s parent to `newParentId` would create a cycle.
 */
export function wouldCreateHierarchyCycle(
  nodeId: string,
  newParentId: string | null | undefined,
  parentByNodeId: ReadonlyMap<string, string | null>,
): boolean {
  if (!newParentId) return false;
  if (nodeId === newParentId) return true;

  const visited = new Set<string>([nodeId]);
  let current: string | null | undefined = newParentId;

  while (current) {
    if (visited.has(current)) {
      return true;
    }
    visited.add(current);
    current = parentByNodeId.get(current) ?? null;
  }

  return false;
}

/**
 * Pure BFS to collect all descendant IDs under `rootId` (excluding `rootId`).
 */
export function collectDescendantIds(
  rootId: string,
  childrenByParentId: ReadonlyMap<string, string[]>,
  maxDepth?: number,
): string[] {
  const result: string[] = [];
  const visited = new Set<string>([rootId]);
  const queue: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];

  while (queue.length > 0) {
    const item = queue.shift()!;
    if (maxDepth !== undefined && item.depth >= maxDepth) {
      continue;
    }
    const children = childrenByParentId.get(item.id) ?? [];
    for (const childId of children) {
      if (!visited.has(childId)) {
        visited.add(childId);
        result.push(childId);
        queue.push({ id: childId, depth: item.depth + 1 });
      }
    }
  }

  return result;
}
