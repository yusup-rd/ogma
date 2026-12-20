import type { Prisma } from "../generated2/database-client/client";

// Take the resume lock before the Library lock when a transaction needs both.
// Material validation excludes concurrent writers, including inserts and restores.
export async function lockEvidenceWrites(
  tx: Prisma.TransactionClient,
  ownerId: string,
  source: "resumes" | "library",
  mode: "shared" | "exclusive" = "shared",
) {
  const key = `evidence:${source}:${ownerId}`;
  if (mode === "exclusive")
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  else
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${key}, 0))`;
}
