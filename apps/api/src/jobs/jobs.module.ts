import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { DocumentPrototypeModule } from "../document-prototype/document-prototype.module";
import { JobsController } from "./jobs.controller";
import { PostingController } from "./posting.controller";
import { JobsService } from "./jobs.service";
import { ResumesModule } from "../resumes/resumes.module";
import { JobToolsController } from "./job-tools.controller";

@Module({
  imports: [DatabaseModule, DocumentPrototypeModule, ResumesModule],
  controllers: [JobsController, JobToolsController, PostingController],
  providers: [JobsService],
})
export class JobsModule {}
