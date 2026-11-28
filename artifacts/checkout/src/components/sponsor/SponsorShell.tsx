import { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { BadgeCheck, BriefcaseBusiness, ClipboardList, LogOut, ScanLine } from "lucide-react";
import logo from "@assets/HRAS_Logo_v02_White_BG.png";

type Props = { children: ReactNode; title: string; eyebrow?: string; onSignOut?: () => void; signingOut?: boolean };

export function SponsorShell({ children, title, eyebrow = "HRAS 2026 · Sponsor workspace", onSignOut, signingOut = false }: Props) {
  const [location] = useLocation();
  const links = [
    { href: "/sponsor/workspace", label: "Workspace", icon: BriefcaseBusiness },
    { href: "/scanner", label: "Lead scanner", icon: ScanLine },
  ];
  return (
    <div className="hras-shell">
      <aside className="hras-sidebar">
        <div className="hras-brand"><img src={logo} alt="HR Analytics Summit" /><span>Partner workspace</span></div>
        <div className="hras-sidebar-label">YOUR SUMMIT</div>
        <nav aria-label="Sponsor workspace navigation">
          {links.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} data-testid={`link-${label.toLowerCase().replaceAll(" ", "-")}`} className={`hras-nav-link ${location === href ? "active" : ""}`}>
              <Icon size={17} aria-hidden="true" /><span>{label}</span>
            </Link>
          ))}
        </nav>
        <div className="hras-sidebar-foot"><BadgeCheck size={16} /> Private sponsor access</div>
        {onSignOut && <button className="hras-signout" type="button" onClick={onSignOut} disabled={signingOut} data-testid="button-sponsor-signout"><LogOut size={15}/>{signingOut ? "Signing out…" : "Sign out"}</button>}
      </aside>
      <main className="hras-main">
        <header className="hras-topbar"><span>{eyebrow}</span><span className="hras-live"><i /> HRAS 2026</span></header>
        <div className="hras-page">
          <div className="hras-page-heading"><div><div className="hras-kicker">PEOPLE &amp; WORKFORCE</div><h1>{title}</h1></div><div className="hras-heading-mark"><ClipboardList size={21} /></div></div>
          {children}
        </div>
      </main>
    </div>
  );
}
