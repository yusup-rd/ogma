import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ContentLibraryModule } from "./content-library/content-library.module";
import { DatabaseModule } from "./database/database.module";
import { DocumentPrototypeModule } from "./document-prototype/document-prototype.module";
import { HealthController } from "./health.controller";
import { OwnerAuthModule } from "./owner-auth/owner-auth.module";
import { ResumeLayoutsModule } from "./resume-layouts/resume-layouts.module";
import { ResumesModule } from "./resumes/resumes.module";
import { ImportsModule } from "./imports/imports.module";
import { JobsModule } from "./jobs/jobs.module";

@Module({
  imports: [
    ConfigModule.forRoot({ envFilePath: ".env.local", isGlobal: true }),
    DatabaseModule,
    OwnerAuthModule,
    DocumentPrototypeModule,
    ResumeLayoutsModule,
    ResumesModule,
    ContentLibraryModule,
    ImportsModule,
    JobsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
