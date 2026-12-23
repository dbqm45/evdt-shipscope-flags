import { Body, Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { Actor, Organization } from "../auth/auth.guard.js";
import { parseRegisterService, parseRotateCredential } from "./flags.input.js";
import { FlagsService } from "./flags.service.js";

/** Management API for the services that read flags, and their credentials. Changes: Admins only. */
@Controller("services")
export class ServicesController {
  constructor(private readonly flags: FlagsService) {}

  @Get()
  list(@Organization() organization: string) {
    return this.flags.listServices(organization);
  }

  /** 201 with the service and its credential; the credential is shown only in this response. */
  @Post()
  register(@Organization() organization: string, @Body() body: unknown, @Actor() actor: string) {
    return this.flags.registerService(organization, parseRegisterService(body), actor);
  }

  /** New credential (shown once); the old one keeps working for 24 h unless the body says "revokePrevious": true. */
  @Post(":id/credential")
  @HttpCode(200)
  rotateCredential(@Organization() organization: string, @Param("id") id: string, @Body() body: unknown, @Actor() actor: string) {
    return this.flags.rotateCredential(organization, id, parseRotateCredential(body).revokePrevious, actor);
  }
}
