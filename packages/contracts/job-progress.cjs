const terminalStatuses = new Set(["rejected", "withdrawn", "no_response"]);
const statusLabels = {
  applied: "Applied",
  offer: "Offer",
  accepted: "Accepted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  no_response: "No response",
};
const rank = (key) =>
  key === "applied"
    ? 0
    : key.startsWith("interview:")
      ? Number(key.split(":")[1]) + 1
      : key === "offer"
        ? 22
        : key === "accepted"
          ? 23
          : 24;
const stageKey = (status, round) =>
  status === "interviewing" ? `interview:${round}` : status;
const stageLabel = (key) =>
  key.startsWith("interview:")
    ? key === "interview:0"
      ? "Interview"
      : `Interview ${key.split(":")[1]}`
    : (statusLabels[key] ?? key);

function applicationPath(job) {
  if (job.status === "saved") return [];
  const path = ["applied"];
  for (const event of [
    ...job.statusHistory,
    { status: job.status, interviewRound: job.interviewRound },
  ]) {
    if (event.status === "saved" || terminalStatuses.has(event.status))
      continue;
    const key = stageKey(event.status, event.interviewRound);
    // Returning to an earlier stage corrects/reopens the displayed path without
    // deleting the immutable events. Never invent intermediate interview rounds.
    const replaced = path.findIndex((entry) => rank(entry) >= rank(key));
    if (replaced >= 0) path.splice(replaced);
    if (key === "accepted" && !path.includes("offer")) path.push("offer");
    path.push(key);
  }
  if (terminalStatuses.has(job.status)) path.push(job.status);
  return path;
}

function filterApplicationDates(jobs, from = "", to = "") {
  return jobs.filter(
    (job) =>
      (!from && !to) ||
      (job.appliedOn !== null &&
        (!from || job.appliedOn >= from) &&
        (!to || job.appliedOn <= to)),
  );
}

function buildApplicationFlow(jobs) {
  const nodes = new Map(),
    links = new Map();
  let total = 0;
  for (const job of jobs) {
    const path = applicationPath(job);
    if (!path.length) continue;
    total++;
    let previous;
    for (let i = 0; i < path.length; i++) {
      const stage = path[i];
      const key = terminalStatuses.has(stage)
        ? `${stage}:${path[i - 1] ?? "applied"}`
        : stage;
      const node = nodes.get(key) ?? {
        id: key,
        stage,
        label: stageLabel(stage),
        depth: 0,
        count: 0,
        current: 0,
        applicationIds: [],
      };
      node.count++;
      node.applicationIds.push(job.id);
      if (i === path.length - 1) node.current++;
      nodes.set(key, node);
      if (previous) {
        const linkKey = `${previous}>${key}`;
        const link = links.get(linkKey) ?? {
          source: previous,
          target: key,
          count: 0,
          applicationIds: [],
        };
        link.count++;
        link.applicationIds.push(job.id);
        links.set(linkKey, link);
      }
      previous = key;
    }
  }
  // Acyclic ranks guarantee termination; repeated passes handle shared nodes
  // whose longest observed incoming path was encountered later in the list.
  for (let pass = 0; pass < nodes.size; pass++) {
    let changed = false;
    for (const link of links.values()) {
      const source = nodes.get(link.source),
        target = nodes.get(link.target);
      if (target.depth <= source.depth) {
        target.depth = source.depth + 1;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return {
    total,
    nodes: [...nodes.values()].sort(
      (a, b) =>
        a.depth - b.depth ||
        rank(a.stage) - rank(b.stage) ||
        a.id.localeCompare(b.id),
    ),
    links: [...links.values()],
  };
}
module.exports = {
  applicationPath,
  filterApplicationDates,
  buildApplicationFlow,
};
