import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useConsumeSponsorInvite } from "@workspace/api-client-react";
import { Notice } from "@/components/sponsor/Ui";
import logo from "@assets/HRAS_Logo_v02_White_BG.png";
import "@/sponsor.css";

export default function SponsorInvite() {
  const [, setLocation] = useLocation();
  const consume = useConsumeSponsorInvite();
  const started = useRef(false);
  const [state, setState] = useState<"checking" | "missing" | "error">("checking");
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = window.location.hash.replace(/^#/, "");
    if (!token) { setState("missing"); return; }
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    consume.mutate({ data: { token } }, {
      onSuccess: (member) => setLocation(member.role === "rep" ? "/scanner" : "/sponsor/workspace"),
      onError: () => setState("error"),
    });
  }, []);
  return <div className="hras-invite-page">
    <div className="hras-invite-card">
      <img src={logo} alt="HR Analytics Summit"/>
      <div className="hras-kicker">HRAS 2026 · PRIVATE ACCESS</div>
      <h1>Joining the sponsor workspace</h1>
      {state === "checking" && <div className="hras-loading" role="status" data-testid="invite-loading">Checking your one-time invitation…</div>}
      {state === "missing" && <Notice kind="warning">This invitation link is missing its private token. Ask your HRAS contact for a new link.</Notice>}
      {state === "error" && <Notice kind="error">This invitation could not be redeemed. It may have expired or already been used. Ask your coordinator for a fresh invitation.</Notice>}
      <p>Secure access for HR Analytics Summit sponsors and representatives.</p>
    </div>
  </div>;
}
