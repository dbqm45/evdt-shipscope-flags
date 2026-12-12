import { useState } from "react";
import { api, failureReason } from "../api/client";
import mark from "../design/marks/di-release-control.svg?url";
import { SuiteIcon } from "../components/common/suiteIcons";
import { LOGIN_ERRORS } from "../lib/loginErrors";
import type { SignedInUser } from "../types";

const INPUT = "dis-input w-full";

/**
 * Emergency Admin sign-in for an identity-provider outage (PRD FR-002): the password from the secrets vault and a
 * reason. The server logs and announces every attempt, so the form says so before anyone uses it.
 */
function BreakGlassForm({ onSignedIn }: { onSignedIn: (user: SignedInUser) => void }) {
  const [password, setPassword] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await api.breakGlass(password, reason));
    } catch (err) {
      setError(failureReason(err));
      setBusy(false);
    }
  }

  return (
    <details className="dis-fieldset text-sm text-muted">
      <summary className="cursor-pointer select-none font-medium text-ink-2">Identity provider down? Emergency access</summary>
      <form
        className="mt-3 space-y-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p>
          Only during an outage of the identity provider. It gives Admin access for one hour; the sign-in, failed attempts and every change are recorded in the
          audit log and announced on the notification channel.
        </p>
        <label className="block">
          <span className="dis-label">Break-glass password</span>
          <input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className={`${INPUT} mt-1.5`} />
        </label>
        <label className="block">
          <span className="dis-label">Reason (kept in the audit log)</span>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. SSO outage, prod flag must be turned off"
            className={`${INPUT} mt-1.5 resize-none`}
          />
        </label>
        {error && (
          <p role="alert" className="text-problem">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !password || reason.trim().length < 10}
          className="dis-btn dis-btn--danger w-full disabled:cursor-not-allowed disabled:opacity-40"
        >
          Sign in with break-glass
        </button>
      </form>
    </details>
  );
}

/**
 * Sign-in through the organisation's identity provider (PRD FR-001): the button sends the browser to the API, which
 * hands over to the provider and comes back with a session. When the API itself is not reachable, the page offers
 * the demo data instead, which needs no sign-in.
 */
export function LoginPage({
  demo,
  error,
  breakGlass = false,
  onOpenDemo,
  onSignedIn,
}: {
  demo: boolean;
  error?: string;
  /** The server has break-glass access set up. */
  breakGlass?: boolean;
  onOpenDemo: () => void;
  onSignedIn?: (user: SignedInUser) => void;
}) {
  return (
    <main className="dis-solo">
      <div className="mb-6 flex items-center gap-3">
        <span className="dis-mark-tile dis-mark-tile--lg">
          <img src={mark} alt="" />
        </span>
        <span className="flex flex-col">
          <span className="text-lg font-semibold text-ink">DI Release Control</span>
          <span className="text-sm text-muted">DI Suite · flag control per environment</span>
        </span>
      </div>
      <section className="dis-frame">
        <div className="dis-card dis-card--pad-lg flex flex-col gap-4">
          <h1 className="dis-h2 m-0">{demo ? "Look around with demo data" : "Sign in"}</h1>
          {error && (
            <div role="alert" className="dis-banner dis-banner--problem m-0">
              <span className="dis-attn__icon dis-attn__icon--problem">
                <SuiteIcon name="problem" />
              </span>
              <p className="dis-banner__text m-0">{(Object.hasOwn(LOGIN_ERRORS, error) && LOGIN_ERRORS[error]) || error}</p>
            </div>
          )}
          {demo ? (
            <>
              <div role="note" className="dis-banner dis-banner--waiting m-0">
                <span className="dis-attn__icon dis-attn__icon--waiting">
                  <SuiteIcon name="waiting" />
                </span>
                <div className="dis-banner__text">
                  <div className="dis-banner__title">The API is not reachable.</div>
                  <div>You can look around with demo data; changes stay in this browser and nothing is saved.</div>
                </div>
              </div>
              <button type="button" onClick={onOpenDemo} className="dis-btn dis-btn--primary w-full">
                Open the demo
              </button>
            </>
          ) : (
            <>
              <p className="m-0 text-sm text-muted">Sign in with your company account. Your role (Viewer, Editor or Admin) comes from it.</p>
              <a href={api.loginUrl} className="dis-btn dis-btn--primary w-full">
                Sign in with SSO
              </a>
              {breakGlass && onSignedIn && <BreakGlassForm onSignedIn={onSignedIn} />}
            </>
          )}
        </div>
      </section>
      <p className="mt-4 text-center text-xs text-muted">Promotion order test → qa → prod</p>
    </main>
  );
}
