import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import { SuiteIcon } from "../common/suiteIcons";
import { appInitials, groupApps, isSuiteAppsList, markOf, safeAppUrl, type SuiteApp, type SuiteAppsList } from "../../lib/suiteApps";

// The suite's app switcher (di-contract 0.38.0): a grid button opening the person's applications in the suite. Its look
// is the pinned copy in ../../design/ (scripts/sync-design.mjs), imported by src/index.css.
const MARKS = import.meta.glob("../../design/marks/*.svg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const LABEL = "DI Suite applications";

function Tile({ app, current, note }: { app: SuiteApp; current: string; note?: string }) {
  const mark = markOf(app.app, MARKS);
  const glyph = (
    <>
      <span className="dis-mark-tile dis-mark-tile--lg" aria-hidden="true">
        {mark ? <img src={mark} alt="" /> : appInitials(app.name)}
      </span>
      <span className="dis-swtile__label">{app.name}</span>
    </>
  );
  if (app.app === current)
    return (
      <span className="dis-swtile is-current" aria-current="page">
        {glyph}
      </span>
    );
  const url = safeAppUrl(app.url);
  if (note || !app.access || !url)
    return (
      <span className="dis-swtile is-locked">
        {glyph}
        <span className="dis-swtile__note">{note ?? (!app.access ? "No access" : "No page here")}</span>
      </span>
    );
  return (
    <a className="dis-swtile" href={url} rel="noopener noreferrer">
      {glyph}
    </a>
  );
}

/** The menu itself, for a list; no state. */
export function SuiteSwitcherMenu({ list, open, onToggle }: { list: SuiteAppsList; open: boolean; onToggle: (open: boolean) => void }) {
  const { mine, more } = groupApps(list);
  return (
    <details className="dis-menu-pop" open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary aria-label={LABEL} title={LABEL} className="dis-iconbtn">
        <SuiteIcon name="grid" />
      </summary>
      <div className="dis-switcher text-left">
        <div className="dis-switcher__head">
          <span className="dis-switcher__title">DI Suite</span>
          <span className="dis-muted">{list.organization}</span>
        </div>
        <div className="dis-switcher__card">
          <div className="dis-switcher__label">Your apps</div>
          <div className="dis-switcher__grid">
            {mine.map((a) => (
              <Tile key={a.app} app={a} current={list.current} />
            ))}
          </div>
          {more.length > 0 && (
            <>
              <div className="dis-switcher__label">More in the suite</div>
              <div className="dis-switcher__grid">
                {more.map((a) => (
                  <Tile key={a.app} app={a} current={list.current} note={a.note} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </details>
  );
}

/**
 * Asks GET /api/suite/apps once a person is signed in; shows the menu only for a list (a person who signed in through
 * the suite). Closes on Escape and on a click outside. Anything else, or a failure, shows nothing.
 */
export function SuiteSwitcher({ enabled }: { enabled: boolean }) {
  const [list, setList] = useState<SuiteAppsList | null>(null);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api
      .suiteApps()
      .then((value) => live && isSuiteAppsList(value) && setList(value))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  if (!enabled || !list) return null;
  return (
    <div ref={wrap}>
      <SuiteSwitcherMenu list={list} open={open} onToggle={setOpen} />
    </div>
  );
}
