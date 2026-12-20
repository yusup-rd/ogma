import { UploadedResumeCheckController } from "./uploaded-resume-check.controller";
import { UploadedResumeCheckService } from "./uploaded-resume-check.service";
import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { DocumentPrototypeModule } from "../document-prototype/document-prototype.module";
import { ResumesController } from "./resumes.controller";
import { ResumesService } from "./resumes.service";
import { ResumeCheckpointsService } from "./resume-checkpoints.service";
import { ResumeAnalysisService } from "./resume-analysis.service";
import { ResumeAnalysisAiService } from "./ai/resume-analysis-ai.service";
import { ImportsModule } from "../imports/imports.module";
import { ResumeSuggestionsService } from "./ai/resume-suggestions.service";
import { ResumeImportService } from "./resume-import.service";

@Module({
  exports: [ResumeAnalysisAiService],
  imports: [DatabaseModule, DocumentPrototypeModule, ImportsModule],
  controllers: [ResumesController, UploadedResumeCheckController],
  providers: [
    UploadedResumeCheckService,
    ResumesService,
    ResumeCheckpointsService,
    ResumeAnalysisService,
    ResumeAnalysisAiService,
    ResumeImportService,
    ResumeSuggestionsService,
  ],
})
export class ResumesModule {}
