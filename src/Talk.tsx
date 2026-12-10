import { useEffect, useRef } from "react";
import { mentionQuery } from "./mentions";
import type { SettingsPage } from "./Settings";
import type { ModelRole } from "./types";

export type TalkTurn = {
  id: string;
  from: "user" | "model";
  text: string;
  quote?: string;
  edit?: { from: number; to: number; snapshot: string; kind: "continue" | "polish" };
  note?: string;
  error?: boolean;
  settingsPage?: SettingsPage;
};

export function Talk({
  roles,
  busy,
  turns,
  draft,
  selectedZi,
  onDraft,
  onSend,
  onApply,
  onOpenSettings,
  open,
  onToggle,
}: {
  roles: ModelRole[];
  busy: boolean;
  turns: TalkTurn[];
  draft: string;
  selectedZi: number;
  onDraft: (value: string) => void;
  onSend: () => void;
  onApply: (id: string) => void;
  onOpenSettings: (page: SettingsPage) => void;
  open: boolean;
  onToggle: () => void;
}) {
  const logRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const query = mentionQuery(draft);
  const matches = query === null
    ? []
    : roles.filter((role) => role.mention.startsWith(query)).slice(0, 6);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [turns, busy]);

  if (!open) {
    return (
      <aside className="rail assist" data-open="no">
        <button type="button" className="rail-reveal" onClick={onToggle}>
          对话
        </button>
      </aside>
    );
  }

  function insertMention(mention: string) {
    const next = draft.replace(/@([^\s@]*)$/, `@${mention} `);
    onDraft(next);
    boxRef.current?.focus();
  }

  return (
    <aside className="rail assist talk" data-open="yes">
      <div className="rail-head">
        <div className="rail-label">
          <h2>对话</h2>
          <button type="button" className="link" onClick={onToggle}>
            收起
          </button>
        </div>
        <p className="model-name">{selectedZi > 0 ? `选中 ${selectedZi.toLocaleString("zh-CN")} 字` : "没有选中文字"}</p>
      </div>
      <div className="talk-log" ref={logRef}>
        {turns.length === 0 ? (
          <p className="quiet-line">
            选中一段文字，输入 @
            <button type="button" className="link" onClick={() => onOpenSettings("roles")}>
              设置里的称呼
            </button>
            ，告诉它怎么改。
          </p>
        ) : null}
        {turns.map((turn) => (
          <div key={turn.id} className={turn.from === "user" ? "bubble user" : "bubble model"}>
            {turn.quote ? <p className="quote">{turn.quote}</p> : null}
            <p>{turn.text}</p>
            {turn.note ? <p className="quiet-line">{turn.note}</p> : null}
            {turn.error ? (
              <button type="button" className="link" onClick={() => onOpenSettings(turn.settingsPage ?? "roles")}>
                打开设置
              </button>
            ) : null}
            {turn.edit ? (
              <button type="button" className="primary" disabled={busy} onClick={() => onApply(turn.id)}>
                {turn.edit.kind === "polish" ? "换上这段" : "插入正文"}
              </button>
            ) : null}
          </div>
        ))}
        {busy ? <p className="quiet-line">正在写…</p> : null}
      </div>
      <form
        className="talk-compose"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && draft.trim()) onSend();
        }}
      >
        {matches.length > 0 ? (
          <div className="mention-menu" role="listbox" aria-label="角色">
            {matches.map((role) => (
              <button key={role.id} type="button" onClick={() => insertMention(role.mention)}>
                @{role.mention}
              </button>
            ))}
          </div>
        ) : null}
        <textarea
          ref={boxRef}
          value={draft}
          rows={3}
          maxLength={1000}
          aria-label="对这段说"
          placeholder={
            roles[0]?.mention ? `@${roles[0].mention} 把这段改得更冷一点` : "@编辑 把这段改得更冷一点"
          }
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey) return;
            event.preventDefault();
            if (matches[0]) {
              insertMention(matches[0].mention);
              return;
            }
            if (!busy && draft.trim()) onSend();
          }}
        />
        <div className="assist-actions">
          <button type="submit" className="primary" disabled={busy || !draft.trim()}>
            发送
          </button>
        </div>
      </form>
    </aside>
  );
}
