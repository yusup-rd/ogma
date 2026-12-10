import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { DocumentPrototypeModule } from "../document-prototype/document-prototype.module";
import { JobsController } from "./jobs.controller";
import { JobsService } from "./jobs.service";

@Module({
  imports: [DatabaseModule, DocumentPrototypeModule],
  controllers: [JobsController],
  providers: [JobsService],
})
export class JobsModule {}
