const { z } = require("zod");
const uploadCheckReviewSchema = z.object({
  id: z.uuid(),
  name: z.string().max(160),
  format: z.enum(["pdf", "docx"]),
  text: z.string().max(200000),
  pageCount: z.int().positive().nullable(),
  warnings: z.array(z.string()),
  expiresAt: z.iso.datetime(),
});
module.exports = { uploadCheckReviewSchema };
