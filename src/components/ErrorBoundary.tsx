import { Component, lazy, Suspense, type ReactNode } from "react";
import { useTranslation } from "../hooks/useTranslation";
import { Link } from "react-router-dom";

// The same interruption can prevent both a route and diagnostics loading.
// The fallback must be usable even when no further chunks are available.
const SupportReport = lazy<(props: {stage: "screen"}) => ReactNode>(() => import("./settings/SupportReport").catch(() => ({
  default: () => null,
})));
interface Props {
  children: ReactNode;
  resetKey: string;
}

interface State {
  error: Error | null;
  resetKey: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    error: null,
    resetKey: this.props.resetKey,
  };

  public static getDerivedStateFromProps({ resetKey }: Props, state: State) {
    return resetKey === state.resetKey ? null : { resetKey, error: null };
  }

  public static getDerivedStateFromError(error: Error) {
    return { error };
  }

  public componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("Screen failed", error, info);
  }

  public render() {
    return this.state.error ? <Recovery /> : this.props.children;
  }
}

function Recovery() {
  const { t } = useTranslation();
  return <section className="mx-auto max-w-md space-y-4 p-6 text-center">
    <h2 className="text-xl font-semibold">{t("screen_failed")}</h2>
    <p role="alert">{t("screen_retry")}</p>
    <div className="flex flex-wrap justify-center gap-3">
      <button type="button" className="yomi-button yomi-button-primary" onClick={() => location.reload()}>{t("screen_reload")}</button>
      <Link to="/library" replace className="yomi-button yomi-button-secondary">{t("open_library")}</Link>
    </div>
    <Suspense fallback={null}><SupportReport stage="screen" /></Suspense>
  </section>;
}

export default ErrorBoundary;
