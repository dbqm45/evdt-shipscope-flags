import clsx from "clsx";
import { useEffect, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import mark from "../../design/marks/di-release-control.svg?url";
import { isStaleCandidate } from "../../lib/businessLogic";
import { ROLE_LABEL } from "../../lib/permissions";
import { useStore } from "../../state/useStore";
import { RoleSwitcher } from "../common/RoleSwitcher";
import { SuiteIcon } from "../common/suiteIcons";
import type { SuiteIconName } from "../common/suiteIconShapes";
import { APP_NAME, initialsOf, NAV_ITEMS, pageFor } from "./nav";
import { OrganizationSwitcher } from "./OrganizationSwitcher";
import { SuiteSwitcher } from "./SuiteSwitcher";

function Banner({ state, title, children, role }: { state: "problem" | "waiting"; title: string; children: ReactNode; role: "alert" | "status" }) {
  const icon: SuiteIconName = state;
  return (
    <div role={role} className={`dis-banner dis-banner--${state}`}>
      <span className={`dis-attn__icon dis-attn__icon--${state}`}>
        <SuiteIcon name={icon} />
      </span>
      <div className="dis-banner__text">
        <div className="dis-banner__title">{title}</div>
        <div>{children}</div>
      </div>
    </div>
  );
}

function DataNotice() {
  const { demo, loadError, user } = useStore();
  if (user?.breakGlass) {
    return (
      <Banner role="alert" state="problem" title="Break-glass session">
        Admin access while the identity provider is down. Every change is recorded as “break-glass” and the session ends within an hour — sign in with SSO again
        as soon as the provider is back.
      </Banner>
    );
  }
  if (loadError) {
    return (
      <Banner role="alert" state="problem" title="Could not load data from the API">
        {loadError}
      </Banner>
    );
  }
  if (!demo) return null;
  return (
    <Banner role="status" state="waiting" title="Demo data">
      The API is not reachable, so changes stay in this browser and are lost on reload.
    </Banner>
  );
}

/**
 * The suite's shell (F2 of the suite redesign): the sidebar with this application's pages and the person, the top bar
 * with the crumbs (starting with the session's organization), the demo role picker, the organization switcher and the
 * suite's app switcher, then the page in one card. On a phone the sidebar folds under the menu button (a checkbox, no
 * script).
 */
export function AppShell({ onLogout }: { onLogout: () => void }) {
  const { flags, user, role, currentUser, staleThresholdDays } = useStore();
  const page = pageFor(useLocation().pathname);
  const toReview = flags.filter((f) => isStaleCandidate(f, staleThresholdDays)).length;
  const name = user?.name ?? currentUser;

  useEffect(() => {
    document.title = `${APP_NAME} — ${page.label}`;
  }, [page]);

  return (
    <div className="dis-shell">
      <aside className="dis-sidebar">
        <input type="checkbox" id="appMenu" className="dis-menu-toggle" />
        <div className="dis-sidebar__app">
          <span className="dis-mark-tile">
            <img src={mark} alt="" />
          </span>
          <span className="dis-sidebar__app-text">
            <span className="dis-sidebar__app-name">{APP_NAME}</span>
            <span className="dis-sidebar__app-code">DI Suite</span>
          </span>
          <label htmlFor="appMenu" className="dis-iconbtn dis-menu-button" title="Menu">
            <SuiteIcon name="menu" />
            <span className="dis-sr">Menu</span>
          </label>
        </div>
        <div className="dis-menu">
          <nav className="dis-sidebar__group" aria-label={APP_NAME}>
            {NAV_ITEMS.map(({ to, label, end, Icon }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => clsx("dis-snav", isActive && "is-active")}>
                <Icon />
                <span className="dis-snav__label">{label}</span>
                {to === "/" && toReview > 0 && (
                  <span className="dis-count bg-waiting-bg text-waiting" title={`${toReview} ${toReview === 1 ? "flag" : "flags"} to review`}>
                    {toReview}
                    <span className="dis-sr"> to review</span>
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="dis-sidebar__spacer" />
          <div className="dis-sidebar__user">
            <span className="dis-avatar dis-avatar--me" aria-hidden="true">
              {initialsOf(name)}
            </span>
            <span className="dis-sidebar__user-text">
              <span className="dis-sidebar__user-name" title={user ? `${user.name} (${user.username})` : name}>
                {name}
              </span>
              <span className="dis-sidebar__user-role">
                {ROLE_LABEL[role]}
                {user?.organization && ` · ${user.organization}`}
              </span>
            </span>
            <button type="button" className="dis-btn dis-btn--ghost dis-btn--sm" onClick={onLogout}>
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <main className="dis-main">
        <div className="dis-page">
          <header className="dis-topbar">
            <nav className="dis-crumbs" aria-label="Breadcrumb">
              {user?.organization && (
                <>
                  {user.organization}
                  <span className="dis-crumbs__sep" aria-hidden="true">
                    /
                  </span>
                </>
              )}
              {APP_NAME}
              <span className="dis-crumbs__sep" aria-hidden="true">
                /
              </span>
              <span className="dis-crumbs__here" aria-current="page">
                {page.label}
              </span>
            </nav>
            <div className="dis-topbar__right">
              {/* Demo mode only; a signed-in user's role comes from the identity provider. */}
              {!user && <RoleSwitcher />}
              {/* With roles in several organizations: which one the session works in. */}
              <OrganizationSwitcher />
              {/* The suite's app switcher, for a person signed in through the suite's identity service. */}
              <SuiteSwitcher enabled={!!user && !user.breakGlass} />
            </div>
          </header>
          <div className="dis-content">
            <DataNotice />
            <Outlet />
          </div>
        </div>
      </main>
    </div>
  );
}
