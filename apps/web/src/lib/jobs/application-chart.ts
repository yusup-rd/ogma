import type {
  ApplicationFlow,
  ApplicationFlowNode,
} from "@ogma/contracts/job-progress";

export interface PositionedApplicationNode extends ApplicationFlowNode {
  x: number;
  y: number;
  height: number;
}

export function layoutApplicationFlow(flow: ApplicationFlow) {
  const columns = new Map<number, ApplicationFlowNode[]>();
  for (const node of flow.nodes)
    columns.set(node.depth, [...(columns.get(node.depth) ?? []), node]);
  const unit = flow.total ? 220 / flow.total : 1;
  const gap = 32;
  const height = Math.max(
    300,
    ...[...columns.values()].map(
      (nodes) =>
        nodes.reduce((sum, node) => sum + Math.max(28, node.count * unit), 0) +
        Math.max(0, nodes.length - 1) * gap +
        48,
    ),
  );
  const nodes: PositionedApplicationNode[] = [];
  for (const [depth, entries] of columns) {
    const used =
      entries.reduce((sum, node) => sum + Math.max(28, node.count * unit), 0) +
      Math.max(0, entries.length - 1) * gap;
    let y = (height - used) / 2;
    for (const node of entries) {
      const nodeHeight = Math.max(28, node.count * unit);
      nodes.push({ ...node, x: 24 + depth * 180, y, height: nodeHeight });
      y += nodeHeight + gap;
    }
  }
  const positions = new Map(nodes.map((node) => [node.id, node]));
  const outgoing = new Map<string, number>(),
    incoming = new Map<string, number>();
  const links = flow.links
    .map((link) => {
      const source = positions.get(link.source),
        target = positions.get(link.target);
      if (!source || !target) return null;
      const weight = link.count * unit;
      const sy =
        source.y +
        (source.height - source.count * unit) / 2 +
        (outgoing.get(source.id) ?? 0) +
        weight / 2;
      const ty =
        target.y +
        (target.height - target.count * unit) / 2 +
        (incoming.get(target.id) ?? 0) +
        weight / 2;
      outgoing.set(source.id, (outgoing.get(source.id) ?? 0) + weight);
      incoming.set(target.id, (incoming.get(target.id) ?? 0) + weight);
      const x1 = source.x + 12,
        x2 = target.x,
        middle = (x1 + x2) / 2;
      return {
        ...link,
        path: `M ${x1} ${sy} C ${middle} ${sy}, ${middle} ${ty}, ${x2} ${ty}`,
        width: weight,
        stage: target.stage,
      };
    })
    .filter((link) => link !== null);
  return {
    nodes,
    links,
    height,
    width: Math.max(360, ...nodes.map((node) => node.x + 160)),
  };
}
