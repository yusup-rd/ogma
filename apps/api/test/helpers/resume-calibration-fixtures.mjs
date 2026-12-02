// Synthetic labels are Ogma editorial expectations, not an employer ATS standard.
// Wide intervals acknowledge language judgment; exact model outputs are not snapshots.
export const calibrationFixtures = [
  {
    id: "vague-duties",
    section: "experience",
    text: "Worked on various things and helped with tasks.",
    ratings: {
      "supporting-detail": [0, 2],
      ownership: [0, 3],
      clarity: [2, 5],
    },
  },
  {
    id: "vague-improvement",
    section: "experience",
    text: "Improved efficiency and made processes better.",
    ratings: {
      "supporting-detail": [0, 2],
      ownership: [0, 3],
      clarity: [2, 5],
    },
  },
  {
    id: "unexplained-number",
    section: "experience",
    text: "Improved results by 25%.",
    ratings: {
      "supporting-detail": [0, 3],
      ownership: [0, 3],
      clarity: [2, 5],
    },
  },
  {
    id: "concrete-qualitative",
    section: "experience",
    text: "Built a CSV validation tool that flagged missing stock codes before warehouse staff imported delivery records.",
    ratings: {
      "supporting-detail": [4, 5],
      ownership: [4, 5],
      clarity: [4, 5],
    },
  },
  {
    id: "concrete-measured",
    section: "experience",
    text: "Automated weekly stock reconciliation with SQL checks, reducing manual review from 4 hours to 1 hour for the warehouse team.",
    ratings: {
      "supporting-detail": [4, 5],
      ownership: [4, 5],
      clarity: [4, 5],
    },
  },
  {
    id: "individual-contribution",
    section: "projects",
    text: "Implemented keyboard navigation and focus restoration for the team's component library so keyboard users could complete account setup.",
    ratings: {
      "supporting-detail": [4, 5],
      ownership: [4, 5],
      clarity: [4, 5],
    },
  },
  {
    id: "volunteer-purpose",
    section: "volunteering",
    text: "Created a bilingual intake checklist for volunteer coordinators to record food allergies before packing household deliveries.",
    ratings: {
      "supporting-detail": [4, 5],
      ownership: [4, 5],
      clarity: [4, 5],
    },
  },
  {
    id: "scale-is-not-impact",
    section: "experience",
    text: "Worked with 10 people on 5 projects.",
    ratings: {
      "supporting-detail": [0, 3],
      ownership: [0, 3],
      clarity: [2, 5],
    },
  },
  {
    id: "student-education",
    section: "education",
    text: "Coursework: databases, algorithms and human-computer interaction. Graduated with departmental honors.",
    ratings: { clarity: [4, 5] },
  },
  {
    id: "academic-publication",
    section: "publications",
    text: "Coauthored a study comparing database indexing strategies for time-series queries.",
    ratings: { clarity: [4, 5] },
  },
  {
    id: "summary-qualifications",
    section: "summary",
    text: "Software engineer experienced in accessible web interfaces, PostgreSQL and automated testing.",
    ratings: { clarity: [4, 5] },
  },
  {
    id: "unclear-writing",
    section: "projects",
    text: "Done stuff things system very good work various.",
    ratings: {
      "supporting-detail": [0, 2],
      ownership: [0, 2],
      clarity: [0, 1],
    },
  },
];

export const calibrationExcerpts = () =>
  calibrationFixtures.map((fixture) => ({
    id: fixture.id,
    section: fixture.section,
    entryId: fixture.id,
    field: fixture.section === "summary" ? "summary" : "description",
    excerpt: fixture.text,
    context: fixture.text,
    contextId: fixture.id,
  }));
