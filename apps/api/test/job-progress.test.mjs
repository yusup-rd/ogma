import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  applicationPath,
  buildApplicationFlow,
  filterApplicationDates,
} from "@ogma/contracts/job-progress";
import { jobDetailsSchema } from "@ogma/contracts/jobs";

const event = (status, interviewRound = 0) => ({
  status,
  interviewRound,
  occurredAt: "2026-04-02T12:00:00.000Z",
});
const job = (status, appliedOn, statusHistory = [], interviewRound = 0) => ({
  id: randomUUID(),
  status,
  appliedOn,
  statusHistory,
  interviewRound,
  archived: false,
});

test("date cohorts use the applied date, include boundaries and retain archived outcomes", () => {
  const rows = [
    job("applied", "2026-03-01"),
    {
      ...job("offer", "2026-03-31", [event("applied"), event("offer")]),
      archived: true,
    },
    job("applied", "2026-04-01"),
    job("applied", null),
    job("applied", "2026-02-28"),
  ];
  assert.deepEqual(
    filterApplicationDates(rows, "2026-03-01", "2026-03-31").map(
      ({ id }) => id,
    ),
    rows.slice(0, 2).map(({ id }) => id),
  );
  assert.equal(filterApplicationDates(rows).length, 5);
  assert.equal(filterApplicationDates(rows, "2026-03-01", "").length, 3);
});

test("recorded interview branches conserve every application and distinguish current from reached stages", () => {
  const rows = [
    job("applied", "2026-03-01"),
    job(
      "rejected",
      "2026-03-02",
      [event("applied"), event("interviewing", 1), event("rejected", 1)],
      1,
    ),
    job(
      "offer",
      "2026-03-03",
      [
        event("applied"),
        event("interviewing", 1),
        event("interviewing", 2),
        event("offer", 2),
      ],
      2,
    ),
    job("accepted", "2026-03-04"),
    job("saved", null),
  ];
  const flow = buildApplicationFlow(rows);
  assert.equal(flow.total, 4);
  assert.equal(flow.nodes.find(({ id }) => id === "interview:1").count, 2);
  assert.equal(flow.nodes.find(({ id }) => id === "interview:2").count, 1);
  assert.equal(flow.nodes.find(({ id }) => id === "offer").count, 2);
  assert.equal(
    flow.nodes.find(({ id }) => id === "rejected:interview:1").current,
    1,
  );
  for (const node of flow.nodes) {
    const outgoing = flow.links
      .filter(({ source }) => source === node.id)
      .reduce((sum, link) => sum + link.count, 0);
    const incoming = flow.links
      .filter(({ target }) => target === node.id)
      .reduce((sum, link) => sum + link.count, 0);
    assert.equal(
      node.count,
      outgoing + node.current,
      `outgoing conservation at ${node.id}`,
    );
    if (node.id !== "applied")
      assert.equal(node.count, incoming, `incoming conservation at ${node.id}`);
  }
});

test("unknown rounds, skipped stages, rejections and reopenings do not fabricate progress or create cycles", () => {
  assert.deepEqual(applicationPath(job("offer", null)), ["applied", "offer"]);
  assert.deepEqual(applicationPath(job("interviewing", null)), [
    "applied",
    "interview:0",
  ]);
  assert.deepEqual(applicationPath(job("rejected", null)), [
    "applied",
    "rejected",
  ]);
  const reopened = job(
    "interviewing",
    "2026-03-01",
    [
      event("applied"),
      event("interviewing", 1),
      event("interviewing", 3),
      event("rejected", 3),
      event("interviewing", 2),
    ],
    2,
  );
  assert.deepEqual(applicationPath(reopened), [
    "applied",
    "interview:1",
    "interview:2",
  ]);
  const flow = buildApplicationFlow([reopened]);
  for (const link of flow.links)
    assert(
      flow.nodes.find(({ id }) => id === link.target).depth >
        flow.nodes.find(({ id }) => id === link.source).depth,
    );
  assert.deepEqual(buildApplicationFlow([]), {
    total: 0,
    nodes: [],
    links: [],
  });
});

test("application dates and round limits validate actual calendar values", () => {
  const details = {
    company: "Synthetic",
    role: "Engineer",
    description: "",
    postingUrl: "",
    status: "applied",
  };
  assert.equal(
    jobDetailsSchema.safeParse({ ...details, appliedOn: "2026-02-30" }).success,
    false,
  );
  assert.equal(
    jobDetailsSchema.safeParse({ ...details, appliedOn: "2028-02-29" }).success,
    true,
  );
  assert.equal(
    jobDetailsSchema.safeParse({ ...details, interviewRound: 21 }).success,
    false,
  );
  assert.equal(
    jobDetailsSchema.safeParse({ ...details, interviewRound: 1.5 }).success,
    false,
  );
});
