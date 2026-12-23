import { Controller, Get, Query } from "@nestjs/common";
import { Organization } from "../auth/auth.guard.js";
import { parseAuditQuery } from "./flags.input.js";
import { FlagsService } from "./flags.service.js";

@Controller("audit-log")
export class AuditLogController {
  constructor(private readonly flags: FlagsService) {}

  /** ?limit=50&before=<nextCursor>&flagKey=&serviceKey=&action=&actor=&q= → { entries, nextCursor? }, newest first. */
  @Get()
  list(@Organization() organization: string, @Query() query: Record<string, unknown>) {
    return this.flags.listAuditLog(organization, parseAuditQuery(query));
  }
}
