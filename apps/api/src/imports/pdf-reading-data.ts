import { z } from "zod";

// Internal parser data only. Never include these text runs in logs or import responses.
export const pdfReadingSchema = z
  .array(
    z.object({
      page: z.int().positive().max(30),
      width: z.number().positive(),
      height: z.number().positive(),
      runs: z
        .array(
          z.object({
            text: z.string().max(200_000),
            x: z.number().finite(),
            y: z.number().finite(),
            width: z.number().finite().nonnegative(),
            height: z.number().finite().nonnegative(),
            direction: z.string(),
            transform: z.array(z.number().finite()).length(6).optional(),
            markedId: z.string().nullable(),
          }),
        )
        .max(50_000),
      tags: z
        .array(
          z.object({
            id: z.string(),
            roles: z.array(z.string()).max(100),
          }),
        )
        .max(50_000)
        .nullable(),
    }),
  )
  .max(30);

export type PdfReadingPage = z.infer<typeof pdfReadingSchema>[number];

export interface ReadingUnit {
  id: string;
  entry: string;
  field?: string;
  section: string;
  page: number;
  column: number;
  order: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
