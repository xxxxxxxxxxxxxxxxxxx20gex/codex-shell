import { Component, Suspense, type PropsWithChildren } from "react";

type Props = PropsWithChildren<{
  fallback?: (retry: () => void) => React.ReactNode;
}>;

export class PluginBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    return this.state.failed
      ? this.props.fallback?.(() => this.setState({ failed: false })) ?? null
      : <Suspense fallback={null}>{this.props.children}</Suspense>;
  }
}

export function PluginFailure({ retry, onClose, standalone }: {
  retry: () => void; onClose: () => void; standalone?: boolean;
}) {
  return <section className={standalone ? "plugin-failure" : "workspace-page plugin-failure"}>
    <span role="alert">插件暂时不可用</span>
    <div><button type="button" onClick={retry}>重试</button>
      <button type="button" onClick={onClose}>{standalone ? "关闭" : "返回会话"}</button></div>
  </section>;
}
