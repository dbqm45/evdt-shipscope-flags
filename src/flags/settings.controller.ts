import { Body, Controller, Get, Post, Put } from "@nestjs/common";
import { Actor, Organization } from "../auth/auth.guard.js";
import { parseNotificationSettings, parseRuleSettings } from "./flags.input.js";
import { FlagsService } from "./flags.service.js";

/**
 * Prod change notifications (the webhook URL only ever leaves the server masked) and rule thresholds: Admins only. The
 * webhook also carries the break-glass alerts, so whoever could redirect it could hide those.
 */
@Controller("settings")
export class SettingsController {
  constructor(private readonly flags: FlagsService) {}

  @Get("rules")
  rules(@Organization() organization: string) {
    return this.flags.getRuleSettings(organization);
  }

  /** Every change is noted in the audit log. */
  @Put("rules")
  setRules(@Organization() organization: string, @Body() body: unknown, @Actor() actor: string) {
    return this.flags.setRuleSettings(organization, parseRuleSettings(body), actor);
  }

  @Get("notifications")
  get(@Organization() organization: string) {
    return this.flags.getNotifications(organization);
  }

  /** Every change is noted in the audit log. */
  @Put("notifications")
  set(@Organization() organization: string, @Body() body: unknown, @Actor() actor: string) {
    return this.flags.setNotifications(organization, parseNotificationSettings(body), actor);
  }

  @Post("notifications/test")
  test(@Organization() organization: string) {
    return this.flags.testNotification(organization);
  }
}
