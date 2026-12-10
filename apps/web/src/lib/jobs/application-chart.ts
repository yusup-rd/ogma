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
  const skips = flow.links.filter((link) => {
    const source = flow.nodes.find((node) => node.id === link.source);
    const target = flow.nodes.find((node) => node.id === link.target);
    return source && target && target.depth > source.depth + 1;
  });
  const laneGap = 16;
  const laneHeights: number[] = [];
  const lanes: { index: number; end: number }[] = [];
  const laneFor = new Map<string, number>();
  // Non-overlapping horizontal spans can share a lane. Reserve its full band
  // thickness above the node field, including corner clearance.
  for (const link of [...skips].sort((a, b) => {
    const depth = (id: string) =>
      flow.nodes.find((node) => node.id === id)?.depth ?? 0;
    return (
      depth(a.source) - depth(b.source) || depth(a.target) - depth(b.target)
    );
  })) {
    const source = flow.nodes.find((node) => node.id === link.source)!;
    const target = flow.nodes.find((node) => node.id === link.target)!;
    let lane = lanes.find((entry) => entry.end < source.depth);
    if (!lane) {
      lane = { index: lanes.length, end: target.depth };
      lanes.push(lane);
    }
    lane.end = target.depth;
    laneHeights[lane.index] = Math.max(
      laneHeights[lane.index] ?? 0,
      link.count * unit,
    );
    laneFor.set(`${link.source}>${link.target}`, lane.index);
  }
  const reserved = laneHeights.reduce((sum, size) => sum + size + laneGap, 0);
  const laneCenters: number[] = [];
  let laneTop = 12;
  for (const size of laneHeights) {
    laneCenters.push(laneTop + size / 2);
    laneTop += size + laneGap;
  }
  // Leave room between columns for a vertical band and the preceding label.
  const stride = Math.max(
    180,
    ...skips.map((link) => 160 + link.count * unit + 32),
  );
  const nodes: PositionedApplicationNode[] = [];
  for (const [depth, entries] of columns) {
    const used =
      entries.reduce((sum, node) => sum + Math.max(28, node.count * unit), 0) +
      Math.max(0, entries.length - 1) * gap;
    let y = reserved + (height - used) / 2;
    for (const node of entries) {
      const nodeHeight = Math.max(28, node.count * unit);
      nodes.push({ ...node, x: 24 + depth * stride, y, height: nodeHeight });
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
      const lane = laneFor.get(`${link.source}>${link.target}`);
      let path = `M ${x1} ${sy} C ${middle} ${sy}, ${middle} ${ty}, ${x2} ${ty}`;
      if (lane !== undefined) {
        const y = laneCenters[lane];
        const exit = source.x + 160 + weight / 2 + 8;
        const enter = target.x - weight / 2 - 8;
        const radius = 8;
        path = `M ${x1} ${sy} H ${exit - radius} Q ${exit} ${sy} ${exit} ${sy - radius} V ${y + radius} Q ${exit} ${y} ${exit + radius} ${y} H ${enter - radius} Q ${enter} ${y} ${enter} ${y + radius} V ${ty - radius} Q ${enter} ${ty} ${enter + radius} ${ty} H ${x2}`;
      }
      return {
        ...link,
        path,
        width: weight,
        stage: target.stage,
      };
    })
    .filter((link) => link !== null);
  return {
    nodes,
    links,
    height: height + reserved,
    width: Math.max(360, ...nodes.map((node) => node.x + 160)),
  };
}
