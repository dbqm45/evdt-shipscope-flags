# DI Release Control dla wielu firm (wielodostępność): plan

Stan: 2026-12-23, plan przyjęty (rekomendacje decyzji 2, 3 i 5 potwierdził właściciel 2026-12-23). Źródło: dbqm45/pdi
`docs/plan-pilot-uzytkownikow.md`, decyzja 5 (wielodostępność w każdej aplikacji, jedna instalacja, organizacja
z podpisanego źródła, test izolacji w CI) i etap 1, punkt 3 (po Sprintdecku i DI Channels).

## Po co

Kilka firm ma używać suity w jednej instalacji. Każda firma to organizacja w DI Identity. Ludzie firmy mają widzieć
i zmieniać tylko flagi, serwisy, dziennik zmian i ustawienia swojej organizacji, a serwis firmy ma czytać przez SDK
tylko jej flagi. Ta sama nazwa flagi albo serwisu może istnieć w dwóch firmach.

## Co jest dziś (sprawdzone 2026-12-23 na `main`, wersja 0.7.13)

- **Logowanie** (`src/auth/auth-config.ts`, `oidc.ts`): z `OIDC_ORGANIZATION` wpuszcza tylko członka tej jednej
  organizacji, a rolę bierze z jej wpisu w claimie `organization`
  (`organization.<alias>.resource_access.di-release-control.roles`); prosi o zakres `organization:*`, więc claim ma
  wszystkie organizacje osoby z rolami. Sesja (`Session`) trzyma jedną rolę, bez organizacji.
- **Dane** (`prisma/schema.prisma`, 9 modeli): `Service`, `ServiceCheckIn`, `Flag`, `FlagEnvironment`,
  `FlagServiceBinding`, `AuditLogEntry`, `NotificationSettings` i `RuleSettings` (po jednym wierszu, `id = 1`),
  `Session`. `Flag.key` i `Service.key` są unikalne w całej bazie; `Flag.dependsOn` i wpisy dziennika wskazują flagę
  i serwis po kluczu.
- **Zapytania**: wszystkie w `src/flags/flags.service.ts` (`FlagsService`), część w transakcji `locked()` z jedną
  globalną blokadą doradczą (`STATE_LOCK`), bo reguły czytają wszystkie flagi. Czyszczenie dziennika
  (`audit-retention.ts`) usuwa stare wpisy z całej bazy.
- **SDK** (`GET /api/v1/sdk/flags`, `sdk-auth.ts`): serwis po swoim poświadczeniu (`tokenHash`), albo stary wspólny
  `SDK_TOKEN`; odpowiedź zawiera wszystkie flagi środowiska albo flagi powiązane z serwisem.
- **Powiadomienia**: jeden webhook (`NotificationSettings`, na start z `NOTIFY_WEBHOOK_URL`), lista dozwolonych hostów
  `NOTIFY_WEBHOOK_HOSTS` dla całego serwera. **Break-glass** daje godzinną sesję Admina bez organizacji.
- **Menu suity** (`suite-apps.ts`) pyta DI Identity o aplikacje osoby w `OIDC_ORGANIZATION`.
- Na serwerze suity `OIDC_ORGANIZATION` = `SUITE_ORGANIZATION` (dbqm45/di-deploy `scripts/suite-secrets.sh`), a
  migracje robi obraz `migrate` (`prisma migrate deploy`) przed startem API.

## Decyzje

1. **Organizacja tylko z ID tokenu przy logowaniu, zapisana w sesji.** Logowanie wpuszcza osobę, która ma rolę
   klienta `di-release-control` w co najmniej jednej organizacji; sesja zapamiętuje organizacje i rolę w każdej
   (`{ alias: rola }`) oraz organizację bieżącą. Nigdy z parametru od przeglądarki bez sprawdzenia z sesją. Odebrana
   rola przestaje działać przy następnym logowaniu, najpóźniej po `SESSION_TTL_HOURS` (domyślnie 12 godzin).
2. **Osoba w kilku organizacjach przełącza organizację w pasku górnym** (rekomendacja; jak w Sprintdecku). Przełącznik
   jest tylko wtedy, gdy organizacji jest kilka; `POST /api/session/organization` (CSRF) przyjmuje tylko organizację
   z sesji, a rola zmienia się na rolę w niej. Wariant: wybór przy każdym logowaniu (prościej, ale osoba w dwóch
   firmach musi się wylogować, żeby zmienić).
3. **Izolacja w dwóch miejscach** (rekomendacja): każde zapytanie `FlagsService` idzie przez jeden pomocnik
   transakcji z organizacją (`scoped(organization, tx => …)`), a Postgres pilnuje tego drugi raz politykami RLS
   (`organization = current_setting('app.organization')`, `FORCE ROW LEVEL SECURITY`, więc także dla właściciela
   tabel), jak w DI Release (ShipScope). Pomyłka w kodzie daje wtedy pusty wynik albo błąd, a nie dane innej firmy.
   Wariant: tylko filtr w aplikacji i test izolacji (mniej pracy, brak drugiej bariery).
4. **Organizacja domyślna** = `OIDC_ORGANIZATION` (na serwerze `SUITE_ORGANIZATION`, `di`). Do niej należą dane
   sprzed zmiany, wspólny `SDK_TOKEN`, webhook z `NOTIFY_WEBHOOK_URL` i dane demo (`db:seed`). Bez organizacji
   (zwykły dostawca OIDC, lokalnie i w testach) wszystko jest w jednej organizacji `default` i działa jak dziś.
5. **Break-glass tylko w organizacji domyślnej** (rekomendacja): to dostęp awaryjny operatora serwera, nie firm
   z pilota. Firmy czekają na powrót dostawcy tożsamości.
6. **Webhook per organizacja**: każda ustawia własny na stronie Notifications (Admin tej organizacji);
   `NOTIFY_WEBHOOK_HOSTS` zostaje listą operatora dla całego serwera.
7. **Kontrakt SDK bez zmian** (`docs/sdk-api.md`): poświadczenie serwisu należy do jednej organizacji, więc
   odpowiedź zawiera tylko jej flagi; adres i kształt odpowiedzi zostają, bez `!` w commicie.

## Kroki

Każdy krok to osobny PR po sygnale właściciela; każdy krok z kodem kończy się wydaniem i wdrożeniem przez di-deploy.

1. **Baza: kolumna organizacji.** Migracja Prisma:
   - `organization text not null` w `Service`, `Flag`, `FlagServiceBinding`, `AuditLogEntry`; unikalność
     `(organization, key)` zamiast `key` w `Flag` i `Service`; powiązanie flagi z serwisem przez klucze złożone
     `(flagId, organization)` i `(serviceId, organization)`, więc baza nie pozwoli powiązać flagi z serwisem innej
     firmy; `ServiceCheckIn` i `FlagEnvironment` dziedziczą organizację po rodzicu (klucz obcy z kaskadą);
   - `NotificationSettings` i `RuleSettings` z kluczem `organization` zamiast `id = 1` (brak wiersza = wartości
     domyślne, jak dziś);
   - istniejące wiersze dostają organizację domyślną (decyzja 4): migracja wpisuje znacznik `''`, a API przy starcie
     raz przypisuje te wiersze organizacji domyślnej i zapisuje w logu, ile ich było; `load-state.ts` zapisuje do
     organizacji domyślnej.

   Kod dalej obsługuje jedną organizację (domyślną), więc zachowanie się nie zmienia. Testy: migracja na bazie
   z danymi sprzed zmiany, ta sama nazwa flagi w dwóch organizacjach, odmowa powiązania między organizacjami.
   - Zrobione 2026-12-23: migracja `20261223210000_organizations`, `src/organization.ts` (`defaultOrganization()`,
     `assignUnownedRows()` jednym poleceniem dla serwisów, flag i powiązań, `UnownedRows` przy starcie API),
     zapytania `FlagsService` w organizacji domyślnej, czyszczenie dziennika z wpisem w dzienniku każdej organizacji,
     `db:seed`/`db:import` zapisują wiersze bez organizacji; testy `src/organization.spec.ts` (OR-01–OR-06).
     Identyfikatory (`flag-<klucz>`, `svc-<klucz>`) są nadal unikalne w całej bazie: ta sama nazwa w drugiej
     organizacji dostanie inny identyfikator w kroku 2.
2. **Serwis i RLS.** Każda metoda `FlagsService` dostaje organizację; jeden pomocnik `scoped()` ustawia
   `app.organization` w transakcji (`set_config(..., true)`); polityki RLS z `FORCE` na tabelach z organizacją
   (sesje bez RLS: nie należą do organizacji, szuka się ich po skrócie tokenu); blokada reguł per organizacja
   (`pg_advisory_xact_lock(STATE_LOCK, hashtext(organization))`). SDK: serwis po poświadczeniu przez funkcję bazy
   zwracającą jego organizację (przed poznaniem organizacji RLS nic by nie pokazał), wspólny `SDK_TOKEN` tylko
   w organizacji domyślnej; czyszczenie dziennika per organizacja. Test izolacji w CI (e2e, dwie organizacje):
   flagi, serwisy, dziennik, ustawienia i odpowiedź SDK jednej nie pokazują nic z drugiej, a zmiana po kluczu
   z drugiej organizacji daje 404.
   - Zrobione 2026-12-24: migracja `20261224090000_organization_rls` (polityki `organization_rows`, `unowned_rows`
     dla wierszy bez organizacji, `read_all_organizations` tylko do odczytu serwisów, flag i dziennika oraz
     `parent_rows` dla stanów flag i meldunków serwisów), pomocniki `scoped()`, `acrossOrganizations()`,
     `forLoading()` i `enterOrganization()` w `src/organization.ts`, każda metoda `FlagsService` z organizacją,
     trasy przez `@Organization()` (na razie organizacja domyślna), blokada reguł per organizacja. Zamiast funkcji
     bazy organizację poświadczenia daje odczyt `acrossOrganizations()`: funkcja właściciela tabel też podlega
     `FORCE`, więc i tak potrzebowałaby takiego wyjątku. Identyfikatory poza organizacją domyślną kończą się
     `~<organizacja>`. Webhook z `NOTIFY_WEBHOOK_URL` i zdarzenia break-glass należą tylko do organizacji
     domyślnej. Testy działają jako rola bez uprawnień superużytkownika (`test/app-role.ts`): OR-07–OR-11
     i `test/organizations.e2e-spec.ts` (ORG-E2E-01–03).
3. **Logowanie i sesja.** Organizacje i role z claimu (decyzja 1), migracja `Session` (`organization`,
   `organizations`), `GET /api/me` z organizacją bieżącą i listą, `POST /api/session/organization` (decyzja 2),
   `@Actor()` i trasy biorą organizację z sesji, menu suity z organizacji bieżącej, break-glass w organizacji
   domyślnej (decyzja 5), komunikat logowania dla osoby bez roli w żadnej organizacji. Testy: claim z dwiema
   organizacjami, rola różna w każdej, przełączenie na organizację spoza sesji = 403.
   - Zrobione 2026-12-24: `membershipsFromClaims()` daje organizacje osoby z rolą w każdej (tylko poprawne aliasy,
     rola tylko z wpisu tej organizacji); `OIDC_ORGANIZATION` nie jest już bramką, tylko organizacją domyślną, od
     której zaczyna jej członek, a inny zaczyna od pierwszej swojej. Migracja `20261224120000_session_organization`
     (`Session.organization`, `organizations`; starsze sesje pracują w organizacji domyślnej), `@Organization()`
     z sesji, `GET /api/me` z organizacją i listą, `POST /api/session/organization` (403 dla organizacji spoza
     listy z logowania), menu suity dla organizacji sesji, break-glass w organizacji domyślnej, nowe komunikaty
     `not-member` i `no-role`. Testy: `auth-config.spec.ts`, logowanie e2e z trzema organizacjami (jedna bez roli)
     oraz ORG-E2E-04 i ORG-E2E-05.
4. **Dashboard.** Nazwa organizacji w pasku bocznym i okruchach, przełącznik w pasku górnym (tylko przy kilku
   organizacjach), po przełączeniu wczytanie danych od nowa; tryb demo bez zmian. Test w przeglądarce (axe-core)
   z przełącznikiem.
   - Zrobione 2026-12-24: okruchy zaczynają się od organizacji sesji, pasek boczny pokazuje rolę z organizacją
     („Admin · acme”), a `OrganizationSwitcher` w pasku górnym (lista `organizationOptions()`: tylko przy dwóch
     i więcej organizacjach, bez trybu demo i break-glass) wywołuje `POST /api/session/organization`. Po zgodzie
     serwera `StoreProvider` (z kluczem organizacji w `App.tsx`) startuje od nowa: dane, rola i menu suity są już
     z nowej organizacji; odmowa zostaje przy bieżącej i pokazuje powód. Testy: ORG-UI-01–09, SHELL-ORG-01–02
     i test w przeglądarce z dwiema organizacjami.
5. **Dokumentacja.** README (organizacje, role w każdej), `CLAUDE.md`, `context/foundation/prd.md` (wielu
   organizacji nie ma już poza zakresem) i `implementation-status.md`, `docs/sdk-api.md` (poświadczenie należy do
   organizacji), `.env.example` (nowe znaczenie `OIDC_ORGANIZATION`); w dbqm45/pdi rozdział o flagach
   w `docs/instrukcja-uzytkownika.md`; w di-deploy opis zmiennych `env.example/release-control.env`.
   - Zrobione 2026-12-24: PRD ma wymaganie FR-018 (wiele organizacji na jednej instalacji), a cel „bez wielu
     organizacji” zawęża się do projektów wewnątrz organizacji; `implementation-status.md` ma wiersz FR-018,
     `docs/sdk-api.md` i `docs/sdk-api.openapi.json` mówią, że poświadczenie czyta tylko flagi organizacji swojego
     serwisu (kontrakt bez zmian), a wspólny `SDK_TOKEN` tylko organizacji domyślnej. README, `CLAUDE.md`
     i `.env.example` opisały organizacje już w krokach 3 i 4. Instrukcja użytkownika w dbqm45/pdi i opis zmiennych
     w dbqm45/di-deploy idą osobnymi PR-ami w tych repozytoriach.

## Czego plan nie robi

- Nie dzieli instalacji na osobne bazy ani schematy: jedna baza, organizacja w wierszu.
- Nie zmienia ról (Viewer, Editor, Admin) ani reguł flag; zmienia tylko to, w jakiej organizacji obowiązują.
- Nie łączy flag między organizacjami ani nie daje operatorowi widoku wszystkich firm.
