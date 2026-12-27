"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Pause, Pencil, X } from "lucide-react";
import { useNexus } from "@/lib/nexus/store";
import { money } from "@/lib/nexus/format";
import { Control, IconControl, useFocusLayer } from "./Primitives";
import { NexusInput, NexusButton } from "./ui";

export default function SpatialApproval(){
  const approval=useNexus(s=>s.approval),execution=useNexus(s=>s.execution),decide=useNexus(s=>s.decideApproval),update=useNexus(s=>s.updateApproval);
  const [review,setReview]=useState(false),[editing,setEditing]=useState(false),[amount,setAmount]=useState(String(approval.amount)),[note,setNote]=useState(approval.note);
  const close=()=>useNexus.setState({panel:null,selectedId:null}),ref=useFocusLayer(true,close),busy=!!execution&&!["review","complete","rejected","idle"].includes(execution.phase);
  const scrollTimer=useRef<ReturnType<typeof setTimeout>|null>(null),[scrolling,setScrolling]=useState(false);
  useEffect(()=>()=>{if(scrollTimer.current)clearTimeout(scrollTimer.current);},[]);
  return <div className={`spatial-approval ${scrolling?"is-scrolling":""}`} ref={ref} role="dialog" aria-label="Finance approval" onScroll={event=>{const el=event.currentTarget;el.style.setProperty("--scroll-indicator-top",`${el.scrollTop+50+(el.scrollTop/el.scrollHeight)*(el.clientHeight-80)}px`);el.style.setProperty("--scroll-indicator-size",`${Math.max(20,(el.clientHeight-80)*el.clientHeight/el.scrollHeight)}px`);setScrolling(true);if(scrollTimer.current)clearTimeout(scrollTimer.current);scrollTimer.current=setTimeout(()=>setScrolling(false),800);}}><span className="decision-attachment" aria-hidden="true"/>
    <div className="decision-heading"><span><Pause size={11}/>APPROVALS</span><IconControl label="Close approval" onClick={close}><X size={13}/></IconControl></div>
    {!approval || approval.amount === 0 || approval.status !== "pending" ? (
      <div className="decision-settled" style={{ padding: "32px 16px", textAlign: "center" }}>
        <Check size={24}/>
        <p>No approvals pending</p>
        <span>Financial proposals requiring owner review will settle here.</span>
      </div>
    ) : <>
      <div className="decision-summary"><span className="eyebrow">RECORD SUPPLIER PROPOSAL</span><strong>{money(approval.amount)}</strong><p>{approval.recipient}</p></div>
      <div className="decision-system"><span>Finance</span><i/><span className="decision-gate"/><i className="pending-path"/><span>Xero</span></div>
      <p className="decision-reason">Owner approval required before recording this proposal.</p>
      <button className="decision-review" aria-expanded={review} onClick={()=>setReview(!review)}>{review?"Close review":"Review details"}<span>{review?"−":"+"}</span></button>
      {review&&<div className="decision-expanded"><dl><dt>Action</dt><dd>{approval.title}</dd><dt>Reference</dt><dd>{approval.note}</dd><dt>Reason</dt><dd>{approval.reason}</dd></dl><button className="decision-edit" onClick={()=>{setEditing(true);setAmount(String(approval.amount));setNote(approval.note);}} disabled={busy}><Pencil size={11}/>Edit proposal</button></div>}
      {editing&&<form className="edit-proposal" onSubmit={event=>{event.preventDefault();const value=Number(amount);if(Number.isFinite(value)&&value>0&&value<=100000000&&note.trim()){update(value,note.trim());setEditing(false);}}}>
        <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginBottom: "14px" }}>
          <NexusInput
            id="proposal-amount"
            label="Proposal amount · SGD"
            value={amount}
            onChange={event=>setAmount(event.target.value)}
            inputMode="decimal"
            pattern="[0-9]+([.][0-9]{1,2})?"
            required
          />
          <NexusInput
            id="proposal-reference"
            label="Reference"
            value={note}
            onChange={event=>setNote(event.target.value)}
            required
            maxLength={120}
          />
        </div>
        <div className="edit-actions" style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
          <NexusButton size="sm" variant="secondary" type="button" onClick={()=>setEditing(false)}>Cancel</NexusButton>
          <NexusButton size="sm" variant="primary" type="submit">Save proposal</NexusButton>
        </div>
      </form>}
      {!editing&&<div className="decision-actions"><NexusButton size="sm" variant="primary" onClick={()=>decide(true)} disabled={busy} icon={<Check size={13}/>}>Approve</NexusButton><NexusButton size="sm" variant="danger" onClick={()=>decide(false)} disabled={busy}>Reject</NexusButton></div>}
    </>}
  </div>;
}
