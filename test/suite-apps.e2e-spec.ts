import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types.js";
import { AppModule } from "./../src/app.module.js";
import { configureApp } from "./../src/app.setup.js";
import { SuiteApps, type SuiteAppsList } from "./../src/auth/suite-apps.js";
import type { PrismaClient } from "./../src/generated/prisma/client.js";
import { as, signIn } from "./auth.js";
import { resetDatabase, testPrisma } from "./db.js";

// GET /api/suite/apps: the suite's app switcher (di-contract 0.38.0) for the signed-in person, with the identity
// service replaced by a stub (its own tests: src/auth/suite-apps.spec.ts).

const SUB = "f1d2c3b4-0000-4000-8000-0000000000b1";
const LIST: SuiteAppsList = {
  organization: "ck-global",
  applications: [
    { app: "di-admin", name: "Admin Console", url: "https://identity.example.com/admin", access: true },
    { app: "di-release-control", name: "DI Release Control", url: "https://release-control.example.com/", access: true },
    { app: "di-channels", name: "DI Channels", url: null, access: false },
  ],
};

describe("the suite's app switcher (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const saved = { ...process.env };
  const asked: string[] = [];
  let answer: SuiteAppsList | null = LIST;

  beforeAll(async () => {
    process.env.OIDC_ORGANIZATION = "ck-global";
    prisma = testPrisma();
    await resetDatabase(prisma);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SuiteApps)
      .useValue({
        forPerson: async (sub: string) => {
          asked.push(sub);
          return answer;
        },
      })
      .compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    process.env = saved;
    await prisma.$disconnect();
  });

  beforeEach(() => {
    asked.length = 0;
    answer = LIST;
  });

  it("SW-E1: gives a person signed in through the suite their applications, never cached by the browser", async () => {
    const cookie = await signIn(prisma, "viewer", "e2e-suite", { subject: SUB });
    const res = await as(app, cookie).get("/api/suite/apps").expect(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({ organization: "ck-global", current: "shipscope-flags", apps: LIST.applications });
    expect(asked).toEqual([SUB]);
  });

  it("SW-E2: no menu without a session subject, for break-glass, or when the identity service has no list", async () => {
    const older = await signIn(prisma, "editor", "e2e-older");
    await as(app, older).get("/api/suite/apps").expect(200, { apps: null });
    const breakGlass = await signIn(prisma, "admin", "break-glass", { subject: SUB, breakGlass: true });
    await as(app, breakGlass).get("/api/suite/apps").expect(200, { apps: null });
    expect(asked).toEqual([]);
    answer = null;
    const person = await signIn(prisma, "viewer", "e2e-not-member", { subject: SUB });
    await as(app, person).get("/api/suite/apps").expect(200, { apps: null });
    expect(asked).toEqual([SUB]);
  });

  it("SW-E3: needs a session", async () => {
    await request(app.getHttpServer()).get("/api/suite/apps").expect(401);
    await request(app.getHttpServer()).get("/api/suite/apps").set("Cookie", "ssf_session=forged").expect(401);
  });
});
