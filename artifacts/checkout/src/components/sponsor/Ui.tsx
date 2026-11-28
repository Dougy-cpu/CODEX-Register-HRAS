import { ReactNode } from "react";
import { AlertCircle, Check, LoaderCircle } from "lucide-react";

export function Button({ children, onClick, type = "button", disabled, quiet = false, testId, className = "" }: {
  children: ReactNode; onClick?: () => void; type?: "button" | "submit"; disabled?: boolean; quiet?: boolean; testId: string; className?: string;
}) {
  return <button type={type} onClick={onClick} disabled={disabled} data-testid={testId} className={`hras-button ${quiet ? "quiet" : ""} ${className}`}>{children}</button>;
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="hras-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function Panel({ title, eyebrow, action, children, className = "" }: { title: string; eyebrow?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`hras-panel ${className}`}><div className="hras-panel-head"><div>{eyebrow && <div className="hras-kicker">{eyebrow}</div>}<h2>{title}</h2></div>{action}</div>{children}</section>;
}
export function LoadingBlock({ label = "Loading workspace" }: { label?: string }) {
  return <div className="hras-loading" role="status" data-testid="loading-state"><LoaderCircle size={18} className="hras-spin" />{label}</div>;
}
export function ErrorBlock({ message = "We couldn’t load this information.", retry }: { message?: string; retry?: () => void }) {
  return <div className="hras-error" role="alert" data-testid="error-state"><AlertCircle size={18} /><span>{message}</span>{retry && <button type="button" onClick={retry} data-testid="button-retry">Try again</button>}</div>;
}
export function EmptyBlock({ title, detail }: { title: string; detail: string }) {
  return <div className="hras-empty" data-testid="empty-state"><div className="hras-empty-icon"><Check size={18} /></div><strong>{title}</strong><span>{detail}</span></div>;
}
export function Status({ children }: { children: string }) {
  const value = children.replaceAll("_", " ");
  return <span className={`hras-status ${children.toLowerCase().replaceAll("_", "-")}`} data-testid={`status-${children}`}>{value}</span>;
}
export function Notice({ children, kind = "info" }: { children: ReactNode; kind?: "info" | "success" | "warning" | "error" }) {
  return <div className={`hras-notice ${kind}`} role={kind === "error" ? "alert" : "status"} data-testid={`notice-${kind}`}>{children}</div>;
}
