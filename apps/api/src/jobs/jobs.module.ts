import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { DocumentPrototypeModule } from "../document-prototype/document-prototype.module";
import { JobsController } from "./jobs.controller";
import { PostingController } from "./posting.controller";
import { JobsService } from "./jobs.service";
import { ResumeAnalysisAiService } from "../resumes/ai/resume-analysis-ai.service";
import { JobToolsController } from "./job-tools.controller";

@Module({
  imports: [DatabaseModule, DocumentPrototypeModule],
  controllers: [JobsController, JobToolsController, PostingController],
  providers: [JobsService, ResumeAnalysisAiService],
})
export class JobsModule {}
