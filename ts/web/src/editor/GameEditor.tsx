import {
  KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Corpus } from "../game/setup";
import { saveCustomGame } from "../game/custom";
import type { EditRequest } from "../ui/NewGame";
import { Checked, checkGame, schema } from "./validate";
import { cursorContext, lineInfo } from "./yamlPaths";
import {
  linkTo,
  reshare,
  share as shareOnline,
  unshare,
  useMyShares,
} from "../ui/myShares";
import { CodeBox } from "../ui/Lobby";
import { useServer } from "../ui/useServer";
import { say } from "../text";

const INDENT = "  ";

/**
 * Writes a game's YAML, checked as you type against the game file schema (and by making
 * the game), with hints from the schema's descriptions for wherever the cursor is
 */
export default function GameEditor({
  initial,
  corpus,
  onClose,
  onUse,
}: {
  initial: EditRequest;
  corpus: Corpus;
  onClose: () => void;
  /** Called with the game's id once it's saved, to choose it */
  onUse: (id: string) => void;
}) {
  const [text, setText] = useState(initial.text);
  const [editing, setEditing] = useState(initial.editing);
  // a copy of a built-in game isn't saved until it's saved
  const [saved, setSaved] = useState<string | undefined>(
    initial.editing ? initial.text : undefined,
  );
  const [cursor, setCursor] = useState({ line: 0, column: 0 });
  const [checked, setChecked] = useState<Checked>({ problems: [] });
  const [saveError, setSaveError] = useState<string>();
  const [discarding, setDiscarding] = useState(false);
  // the game as shared on the motli server (by this browser), for others to open in their
  // editor: the share it was opened from, or else the last made of a game with its id
  const myGames = useMyShares("games");
  const [shareId, setShareId] = useState(initial.shared);
  // the text as last shared, so there's only something to update once it's changed
  const [sharedText, setSharedText] = useState(
    initial.shared ? initial.text : undefined,
  );
  const [sharing, setSharing] = useState(false);
  const [unsharing, setUnsharing] = useState(false);
  const server = useServer();
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const pendingSelection = useRef<number | undefined>(undefined);

  // checked a moment after typing stops
  useEffect(() => {
    const timer = setTimeout(() => setChecked(checkGame(text, corpus)), 300);
    return () => clearTimeout(timer);
  }, [text, corpus]);

  useLayoutEffect(() => {
    const at = pendingSelection.current;
    if (at != null && area.current) {
      area.current.focus();
      area.current.setSelectionRange(at, at);
      pendingSelection.current = undefined;
      updateCursor();
    }
  });

  const lines = useMemo(() => lineInfo(text), [text]);
  const problemLines = new Set(
    checked.problems.map((p) => p.line).filter((l) => l != null),
  );

  function updateCursor() {
    const el = area.current;
    if (!el) return;
    const before = el.value.slice(0, el.selectionStart);
    const line = before.split("\n").length - 1;
    setCursor({ line, column: before.length - before.lastIndexOf("\n") - 1 });
  }

  /** Replaces the selection (or a range) with text, keeping the browser's undo history */
  function insert(value: string, from?: number, to?: number) {
    const el = area.current;
    if (!el) return;
    el.focus();
    if (from != null) {
      el.setSelectionRange(from, to ?? from);
    }
    const start = el.selectionStart;
    if (!document.execCommand("insertText", false, value)) {
      const next =
        el.value.slice(0, start) + value + el.value.slice(el.selectionEnd);
      setText(next);
    }
    pendingSelection.current = start + value.length;
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      insert(INDENT);
    } else if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
      // keep the indentation, one more inside a key that opens a map
      e.preventDefault();
      const before = el.value.slice(0, el.selectionStart);
      const current = before.slice(before.lastIndexOf("\n") + 1);
      const indent = /^\s*/.exec(current)![0];
      const opens = /:\s*(#.*)?$/.test(current);
      insert(`\n${indent}${opens ? INDENT : ""}`);
    }
  }

  function goToLine(line: number) {
    const el = area.current;
    if (!el) return;
    const start =
      text.split("\n").slice(0, line).join("\n").length + (line ? 1 : 0);
    el.focus();
    el.setSelectionRange(start, start);
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 20;
    el.scrollTop = Math.max(0, (line - 3) * lineHeight);
    updateCursor();
  }

  // what's at the cursor, and what can go there
  const { nav } = schema();
  const context = cursorContext(lines, text, cursor.line, cursor.column);
  const here = context.path ? nav.hint(context.path) : undefined;
  const inside = nav.hint(context.parent);
  const present = new Set(
    lines
      .filter(
        (l) =>
          l.key != null &&
          l.path.length === context.parent.length + 1 &&
          context.parent.every((k, i) => l.path[i] === k),
      )
      .map((l) => l.key),
  );
  const suggestions = inside.keys.filter((k) => !present.has(k.key));

  function addKey(key: string) {
    const all = text.split("\n");
    const lineStart =
      all.slice(0, cursor.line).join("\n").length + (cursor.line ? 1 : 0);
    const pad = " ".repeat(context.indent);
    if (context.fillLine) {
      insert(`${pad}${key}:`, lineStart, lineStart + all[cursor.line].length);
    } else {
      const lineEnd = lineStart + all[cursor.line].length;
      insert(`\n${pad}${key}:`, lineEnd);
    }
  }

  const dirty = text !== saved;
  function save(): string | undefined {
    try {
      const def = saveCustomGame(text, editing);
      setSaved(text);
      setEditing(def.id);
      setSaveError(undefined);
      return def.id;
    } catch (e) {
      setSaveError((e as Error).message);
      return undefined;
    }
  }

  // the name, even while the file has problems
  const name =
    checked.definition?.name ?? /^name:[ \t]*(.+?)[ \t]*$/m.exec(text)?.[1];
  const valid = checked.problems.length === 0 && checked.definition != null;

  /** Saves the file to this computer, e.g. for the terminals' games folder */
  function download() {
    const id = /^id:[ \t]*([\w-]+)/m.exec(text)?.[1] ?? "game";
    const url = URL.createObjectURL(new Blob([text], { type: "text/yaml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${id}.yaml`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const gameId = checked.definition?.id ?? editing;
  const mine =
    myGames.find((s) => s.id === shareId) ??
    (gameId ? myGames.find((s) => s.gameId === gameId) : undefined);

  /**
   * Saves the game to the motli server, for a link others can open it from, or updates
   * it there if it's been shared already: the link stays the same
   */
  async function share() {
    if (!checked.definition) {
      return;
    }
    setSharing(true);
    try {
      const id = checked.definition.id;
      const saved = mine
        ? await reshare("games", mine, text, id, name)
        : await shareOnline("games", text, id, name);
      setShareId(saved.id);
      setSharedText(text);
      setSaveError(undefined);
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSharing(false);
    }
  }

  /** Takes the game down from the server, once asked twice */
  async function stopSharing() {
    if (!mine) {
      return;
    }
    if (!unsharing) {
      setUnsharing(true);
      return;
    }
    try {
      await unshare("games", mine);
      setShareId(undefined);
      setSharedText(undefined);
      setSaveError(undefined);
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setUnsharing(false);
    }
  }
  return (
    <div className="overlay">
      <section className="card editor" aria-label={say("editor.label")}>
        <header className="editor-head">
          <div>
            <p className="eyebrow">{say("editor.eyebrow")}</p>
            <h2>{name ?? say("editor.untitled")}</h2>
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => {
                if (dirty && !discarding) {
                  setDiscarding(true);
                } else {
                  onClose();
                }
              }}
              onBlur={() => setDiscarding(false)}
            >
              {say(discarding ? "editor.discard" : "editor.back")}
            </button>
            <button
              type="button"
              className="text-button"
              onClick={download}
              title={say("editor.downloadTitle")}
            >
              {say("editor.download")}
            </button>
            {server?.games && (
              <button
                type="button"
                className="text-button"
                disabled={!valid || sharing || (mine && sharedText === text)}
                onClick={() => void share()}
                title={say(
                  mine ? "editor.updateShareTitle" : "editor.shareTitle",
                )}
              >
                {say(
                  sharing
                    ? "editor.sharing"
                    : mine
                      ? sharedText === text
                        ? "editor.shared"
                        : "editor.updateShare"
                      : "editor.share",
                )}
              </button>
            )}
            <button
              type="button"
              className="text-button"
              disabled={!valid || !dirty}
              onClick={() => save()}
            >
              {say(dirty ? "editor.save" : "editor.saved")}
            </button>
            <button
              type="button"
              className="play-button"
              disabled={!valid}
              onClick={() => {
                const id = dirty ? save() : (editing ?? save());
                if (id) onUse(id);
              }}
            >
              {say("editor.saveAndChoose")}
            </button>
          </div>
        </header>
        <div className="editor-body">
          <div className="code-area">
            <div className="gutter" aria-hidden="true" ref={gutter}>
              {text.split("\n").map((_, i) => (
                <div
                  key={i}
                  className={`${problemLines.has(i) ? "problem" : ""} ${i === cursor.line ? "current" : ""}`}
                >
                  {i + 1}
                </div>
              ))}
            </div>
            <textarea
              ref={area}
              className="code"
              aria-label={say("editor.code")}
              spellCheck={false}
              wrap="off"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                updateCursor();
              }}
              onKeyDown={onKeyDown}
              onKeyUp={updateCursor}
              onClick={updateCursor}
              onSelect={updateCursor}
              onScroll={(e) => {
                if (gutter.current) {
                  gutter.current.scrollTop = e.currentTarget.scrollTop;
                }
              }}
            />
          </div>
          <aside className="editor-side">
            <section
              aria-label={say("editor.problemsLabel")}
              className="problems"
            >
              <h3>
                {checked.problems.length === 0
                  ? say(valid ? "editor.noProblems" : "editor.checking")
                  : say("editor.problems", { count: checked.problems.length })}
              </h3>
              <ul>
                {checked.problems.map((p, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className="problem-link"
                      onClick={() => p.line != null && goToLine(p.line)}
                    >
                      {p.line != null && (
                        <span className="line-ref">
                          {say("editor.line", { line: p.line + 1 })}
                        </span>
                      )}
                      {p.message}
                    </button>
                  </li>
                ))}
              </ul>
              {saveError && <p className="form-error">{saveError}</p>}
              {server?.games && mine && (
                <div className="shared-online">
                  <p className="hint">
                    {say("editor.sharedAs", { title: mine.title })}
                  </p>
                  <CodeBox
                    code={linkTo("games", mine.id)}
                    label={say("editor.shareLink")}
                  />
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => void stopSharing()}
                    onBlur={() => setUnsharing(false)}
                  >
                    {say(
                      unsharing ? "shares.confirmDelete" : "editor.stopSharing",
                    )}
                  </button>
                </div>
              )}
            </section>
            <section aria-label={say("editor.hintsLabel")} className="hints">
              <h3>
                {context.path
                  ? context.path.join(" › ")
                  : context.parent.length
                    ? say("editor.inside", { path: context.parent.join(" › ") })
                    : say("editor.topLevel")}
              </h3>
              {here?.description && <p>{here.description}</p>}
              {here && (here.type || here.values || here.default != null) && (
                <p className="hint">
                  {here.values
                    ? say("editor.oneOf", {
                        values: here.values
                          .map((v) => JSON.stringify(v))
                          .join(", "),
                      })
                    : here.type && say("editor.takes", { type: here.type })}
                  {here.default !== undefined &&
                    here.default !== null &&
                    say("editor.default", {
                      value: JSON.stringify(here.default),
                    })}
                </p>
              )}
              {!context.path && inside.description && (
                <p>{inside.description}</p>
              )}
              {suggestions.length > 0 && (
                <>
                  <p className="eyebrow">
                    {say(
                      context.parent.length
                        ? "editor.canGoHere"
                        : "editor.canGoTop",
                    )}
                  </p>
                  <ul className="suggestions">
                    {suggestions.map((k) => (
                      <li key={k.key}>
                        <button
                          type="button"
                          className="suggestion"
                          onClick={() => addKey(k.key)}
                          title={say("editor.add", { key: k.key })}
                        >
                          <code>{k.key}</code>
                          {k.description && <span>{k.description}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </aside>
        </div>
      </section>
    </div>
  );
}
