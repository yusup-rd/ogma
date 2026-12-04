import type { z } from "zod";

export interface UploadCheckReview {
  id: string;
  name: string;
  format: "pdf" | "docx";
  text: string;
  pageCount: number | null;
  warnings: string[];
  expiresAt: string;
}
export const uploadCheckReviewSchema: z.ZodType<UploadCheckReview>;
