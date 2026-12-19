import { RuntimeLogPanel } from "../runtime/RuntimeLogPanel";
import { RuntimeNoticeList } from "../runtime/RuntimeNoticeList";
import type { RuntimeLogStore } from "../runtime/runtimeLogStore";
import type { RuntimeNoticeStore } from "../runtime/runtimeNoticeStore";

interface Props {
  noticeStore: RuntimeNoticeStore;
  logStore: RuntimeLogStore;
}

export function DiagnosticsPreferences({ noticeStore, logStore }: Props) {
  return (
    <div className="preferences-section preferences-diagnostics">
      <h3>诊断</h3>
      <div className="preferences-group">
        <RuntimeNoticeList store={noticeStore} />
        <RuntimeLogPanel store={logStore} />
      </div>
    </div>
  );
}
