import { useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import type { RuntimeNoticeStore } from "./runtimeNoticeStore";
import "./RuntimeNotices.css";

interface Props {
  store: RuntimeNoticeStore;
}

export function RuntimeNoticeList({ store }: Props) {
  const notices = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return (
    <section className="preferences-runtime-card runtime-notice-list" aria-label="运行提示">
      <header>
        <span>运行提示</span>
        <button className="secondary-button" type="button" disabled={notices.length === 0} onClick={store.clear}>清空提示</button>
      </header>
      {notices.length === 0 ? <p>当前没有 app-server 警告。</p> : notices.slice().reverse().map((notice) => (
        <article key={notice.id} data-kind={notice.kind}>
          <div><strong>{notice.title}</strong><CompactIconButton onClick={() => store.dismiss(notice.id)} label="忽略" icon={<X aria-hidden="true" />} /></div>
          <p>{notice.message}</p>
          {notice.threadId && <code>会话：{notice.threadId} · 回合：{notice.turnId}</code>}
          {notice.path && <code>{notice.path}</code>}
        </article>
      ))}
    </section>
  );
}
