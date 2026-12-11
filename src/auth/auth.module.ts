import { Logger, Module } from "@nestjs/common";
import { FlagsModule } from "../flags/flags.module.js";
import { AuthController } from "./auth.controller.js";
import { OidcClient } from "./oidc.js";
import { Sessions } from "./sessions.js";
import { SuiteApps } from "./suite-apps.js";

const suiteAppsLogger = new Logger(SuiteApps.name);

@Module({
  imports: [FlagsModule],
  controllers: [AuthController],
  providers: [
    OidcClient,
    Sessions,
    {
      provide: SuiteApps,
      inject: [OidcClient],
      useFactory: (oidc: OidcClient) => new SuiteApps(oidc.config, { log: (reason) => suiteAppsLogger.warn(`No suite app switcher: ${reason}`) }),
    },
  ],
  exports: [Sessions],
})
export class AuthModule {}
