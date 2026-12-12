import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, failureReason } from "../api/client";
import { useStore } from "../state/useStore";
import { Toggle } from "../components/common/Toggle";

/** Flags notified about on their own (`notify`, set in the flag's panel), also while the switch for every flag is off. */
function FlagsNotifiedOnTheirOwn({ allFlags }: { allFlags: boolean }) {
  const { flags } = useStore();
  const notified = flags.filter((f) => f.notify);
  return (
    <section aria-labelledby="own-title" className="max-w-2xl space-y-3 rounded-lg border border-line bg-card p-6">
      <div>
        <h2 id="own-title" className="text-sm font-semibold text-ink">
          Flags notified on their own
        </h2>
        <p className="mt-1 text-xs text-muted">
          {allFlags
            ? "Every flag is notified about now; these stay notified when the switch above is turned off."
            : "Only these flags are notified about now, because the switch above is off."}{" "}
          Set it in a flag's panel.
        </p>
      </div>
      {notified.length === 0 ? (
        <p className="text-xs text-muted">None.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {notified.map((f) => (
            <li key={f.key}>
              <Link to={`/?flag=${encodeURIComponent(f.key)}`} className="dis-tag hover:bg-hover">
                {f.key}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function NotificationsPage() {
  const { role, demo } = useStore();
  // Admins only: the webhook also carries the break-glass alerts.
  const editable = role === "admin";
  const [enabled, setEnabled] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (demo) return;
    api
      .getNotifications()
      .then((s) => {
        setEnabled(s.enabled);
        setWebhookUrl(s.webhookUrl);
      })
      .catch((err: unknown) => setMessage({ tone: "error", text: `Could not load the settings: ${failureReason(err)}` }));
  }, [demo]);

  /** `previous` is restored when the server refuses (the toggle flips `enabled` before saving). */
  async function save(nextEnabled = enabled, previous = enabled) {
    if (nextEnabled && !/^https:\/\//.test(webhookUrl.trim())) {
      setEnabled(previous);
      setMessage({ tone: "error", text: "Enter a valid https webhook URL first." });
      return;
    }
    if (demo) {
      setEnabled(nextEnabled);
      setMessage({ tone: "ok", text: "Kept in this browser only — the API is not running (demo data)." });
      return;
    }
    setBusy(true);
    try {
      const saved = await api.saveNotifications({ enabled: nextEnabled, webhookUrl: webhookUrl.trim() });
      setEnabled(saved.enabled);
      setWebhookUrl(saved.webhookUrl);
      setMessage({ tone: "ok", text: "Saved." });
    } catch (err) {
      setEnabled(previous);
      setMessage({ tone: "error", text: `Not saved: ${failureReason(err)}` });
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    if (demo) {
      setMessage({ tone: "error", text: "Could not send: the API is not running (demo data)." });
      return;
    }
    setBusy(true);
    try {
      const result = await api.testNotification();
      setMessage(result.ok ? { tone: "ok", text: "Test message sent." } : { tone: "error", text: `Could not send: ${result.error ?? "unknown error"}` });
    } catch (err) {
      setMessage({ tone: "error", text: `Could not send: ${failureReason(err)}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="dis-h1">Notifications</h1>
        <p className="dis-lead mb-0">Get told the moment a flag changes in production.</p>
      </div>

      <section aria-labelledby="prod-title" className="max-w-2xl space-y-4 rounded-lg border border-line bg-card p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 id="prod-title" className="text-sm font-semibold text-ink">
              Production change notifications
            </h2>
            <p className="mt-1 text-xs text-muted">
              Sends a message to a Slack-compatible webhook whenever a flag is turned on or off in prod. This switch covers every flag; a single flag can be
              notified about on its own from its panel. Sent by the API, so it also covers changes made outside this screen; a failed message is retried twice
              and then noted in the audit log. The same webhook gets the break-glass sign-in alerts.
            </p>
          </div>
          <Toggle
            label="Production change notifications"
            checked={enabled}
            disabled={!editable || busy}
            onClick={() => {
              const next = !enabled;
              setEnabled(next);
              void save(next, enabled);
            }}
          />
        </div>

        <label className="block">
          <span className="dis-label">Webhook URL</span>
          <input
            value={webhookUrl}
            disabled={!editable}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="https://hooks.slack.com/services/…"
            className="dis-input mt-1.5 w-full disabled:opacity-60"
          />
          <span className="mt-1.5 block text-[11px] text-muted">
            The saved URL is a secret, so only its start and end are shown. Paste a new one to replace it.
          </span>
        </label>

        <div className="flex items-center gap-2">
          <button onClick={() => void save()} disabled={!editable || busy} className="dis-btn dis-btn--primary disabled:cursor-not-allowed disabled:opacity-40">
            Save
          </button>
          <button
            onClick={() => void sendTest()}
            disabled={!editable || busy || !webhookUrl}
            className="dis-btn disabled:cursor-not-allowed disabled:opacity-40"
          >
            Send test message
          </button>
          {message && <span className={message.tone === "ok" ? "text-xs text-ok" : "text-xs text-problem"}>{message.text}</span>}
        </div>
        {!editable && <p className="text-xs text-muted">Only Admins can change notifications.</p>}
      </section>

      <FlagsNotifiedOnTheirOwn allFlags={enabled} />
    </div>
  );
}
