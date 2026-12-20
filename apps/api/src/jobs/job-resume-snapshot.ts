import { ConflictException, NotFoundException } from "@nestjs/common";
import { resolveResume } from "@ogma/contracts/resolve-resume";
import { resumeDocumentSchema } from "@ogma/contracts/resume-workspace";
import type { ResumeAttachment } from "@ogma/contracts/jobs";
import { z } from "zod";
import type { Prisma } from "../generated2/database-client/client";
import { getResumeLayout } from "../resume-layouts/layout-catalog";
import {
  layoutDraftSchema,
  resolvedLayoutSnapshotV1Schema,
} from "../resume-layouts/layout-draft";

export async function snapshotApplicationResume(
  transaction: Prisma.TransactionClient,
  ownerId: string,
  selection: ResumeAttachment,
) {
  // Pin the selected saved version while resolving and copying it. No named
  // checkpoint, autosave, or change to the source CV is needed for an application.
  const locked = await transaction.$queryRaw<
    { id: string }[]
  >`SELECT id FROM resumes WHERE id = ${selection.id}::uuid AND owner_id = ${ownerId}::uuid AND archived_at IS NULL FOR SHARE`;
  if (!locked.length) throw new NotFoundException("Selected resume not found.");
  const resume = await transaction.resume.findUnique({
    where: { id: selection.id, ownerId, archivedAt: null },
  });
  if (!resume) throw new NotFoundException("Selected resume not found.");
  if (resume.draftRevision !== selection.expectedRevision)
    throw new ConflictException({
      message: "The selected resume changed. Review its latest saved version.",
      reason: "resume_revision",
    });
  const document = resumeDocumentSchema.parse(resume.document);
  const layout = getResumeLayout(document.layoutId);
  if (!layout)
    throw new ConflictException("This resume template is unavailable.");
  const resolved = resolvedLayoutSnapshotV1Schema.parse(
    layoutDraftSchema.parse(resolveResume(document, layout)),
  );
  const jsonObject = z.record(z.string(), z.json());
  const serializedDocument: unknown = JSON.parse(JSON.stringify(document));
  const serializedResolved: unknown = JSON.parse(JSON.stringify(resolved));
  return {
    resumeId: resume.id,
    checkpointId: null,
    checkpointName: resume.title,
    resumeTitle: resume.title,
    draftRevision: resume.draftRevision,
    layoutVersion: 1,
    document: jsonObject.parse(serializedDocument),
    resolved: jsonObject.parse(serializedResolved),
  };
}
