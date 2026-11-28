import { useState } from "react";
import type { Share } from "../net/server";
import { CodeBox } from "./Lobby";
import {
  loadMine,
  linkTo,
  MyShare,
  ShareKind,
  unshare,
  useMyShares,
} from "./myShares";
import { say } from "../text";

/**
 * What's been shared online from this browser: games, and puzzles set for games, each with
 * its link, and buttons to edit it (keeping its link) or take it down
 */
export function SharedOnline({
  kinds,
  onEdit,
}: {
  /** The kinds the server takes */
  kinds: ShareKind[];
  /** Opens something shared, at its current version, for editing */
  onEdit: (kind: ShareKind, mine: MyShare, current: Share) => void;
}) {
  const games = useMyShares("games");
  const sets = useMyShares("sets");
  const lists = { games, sets };
  return (
    <div className="shared-online-panel">
      {kinds.map((kind) => (
        <section key={kind} aria-label={say(`shares.${kind}`)}>
          <h3>{say(`shares.${kind}`)}</h3>
          {lists[kind].length === 0 ? (
            <p className="hint">{say(`shares.${kind}None`)}</p>
          ) : (
            <ul>
              {lists[kind].map((mine) => (
                <SharedItem
                  key={mine.id}
                  kind={kind}
                  mine={mine}
                  onEdit={(current) => onEdit(kind, mine, current)}
                />
              ))}
            </ul>
          )}
        </section>
      ))}
      <p className="hint">{say("shares.hint")}</p>
    </div>
  );
}

function SharedItem({
  kind,
  mine,
  onEdit,
}: {
  kind: ShareKind;
  mine: MyShare;
  onEdit: (current: Share) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="shared-item">
      <div className="shared-item-head">
        <span className="shared-title">
          {mine.title} <span className="hint">{mine.id}</span>
        </span>
        <span className="shared-actions">
          <button
            type="button"
            className="text-button"
            aria-expanded={showLink}
            onClick={() => setShowLink((s) => !s)}
          >
            {say("shares.link")}
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() =>
              void run(async () => onEdit(await loadMine(kind, mine)))
            }
          >
            {say("shares.edit")}
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => {
              if (deleting) {
                setDeleting(false);
                void run(() => unshare(kind, mine));
              } else {
                setDeleting(true);
              }
            }}
            onBlur={() => setDeleting(false)}
          >
            {say(deleting ? "shares.confirmDelete" : "shares.delete")}
          </button>
        </span>
      </div>
      {showLink && (
        <CodeBox
          code={linkTo(kind, mine.id)}
          label={say("shares.linkLabel", { title: mine.title })}
        />
      )}
      {error && <p className="form-error">{error}</p>}
    </li>
  );
}
