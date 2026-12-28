"use client";

import { useRouter } from "next/navigation";
import {
  ArrowUpRight, Bot, Building2, CalendarDays, CheckCheck, FileText, Files, Folders,
  MessageCircle, Plug, Plus, ShoppingCart, UserRound,
} from "lucide-react";
import { useNexus } from "@/lib/nexus/store";
import { CO_NEURAL_CORES } from "@/lib/nexus/seed";
import TodayBriefCard from "./TodayBriefCard";
import s from "./directory.module.css";

const tools = new Map([
  ["today", CalendarDays], ["chat", MessageCircle], ["workforce", Bot],
  ["connections", Plug], ["approvals", CheckCheck], ["second-brain", Files],
  ["invoices", FileText], ["shopping", ShoppingCart],
]);

export default function WorkspaceDirectory({ immigrationIds }: { immigrationIds: string[] }) {
  const router = useRouter();
  const workspaceId = useNexus(state => state.workspaceId);
  const workspaces = useNexus(state => state.workspaces);
  const agents = useNexus(state => state.workforce);
  const workforceStatus = useNexus(state => state.workforceStatus);
  const select = useNexus(state => state.selectNode);
  const openWorkspace = (id: string) => {
    if (useNexus.getState().enterWorkspace(id)) {
      router.push("/app/w/" + encodeURIComponent(id) + (immigrationIds.includes(id) ? "/immigration" : ""));
    }
  };
  const path = "/app/w/" + encodeURIComponent(workspaceId ?? "") + "/";
  return (
    <section id="workspace-directory" tabIndex={-1} className={s.directory} aria-label={workspaceId ? "Workspace tools" : "All workspaces"}>
      {!workspaceId ? <>
        <div className={s.heading}>
          <h2>All workspaces</h2>
          <button type="button" className={s.add} onClick={() => useNexus.getState().setCreateWorkspaceOpen(true)}>
            <Plus size={16}/>New workspace
          </button>
        </div>
        <div className={s.grid}>
          {workspaces.filter(w => w.status === "ACTIVE").map(w => {
            const cases = immigrationIds.includes(w.id);
            const Icon = cases ? Folders : w.type === "PERSONAL" ? UserRound : Building2;
            return <button type="button" className={s.card} key={w.id} onClick={() => openWorkspace(w.id)}>
              <Icon aria-hidden="true"/>
              <span>{w.name}<small>{cases ? "Immigration cases" : w.type === "PERSONAL" ? "Personal workspace" : "Business workspace"}</small></span>
              <ArrowUpRight aria-hidden="true"/>
            </button>;
          })}
        </div>
      </> : <>
        <div className={s.heading}>
          <h2>Workspace tools</h2>
          <button type="button" className={s.link} onClick={() => router.push(path + "settings")}>Settings <ArrowUpRight size={15}/></button>
        </div>
        <div className={s.grid}>
          {CO_NEURAL_CORES.map(core => {
            const Icon = tools.get(core.page) || Folders;
            return <button type="button" className={s.card} key={core.id} onClick={() => router.push(path + core.page)}>
              <Icon aria-hidden="true"/>
              <span>{core.label}<small>{core.role}</small></span>
              <ArrowUpRight aria-hidden="true"/>
            </button>;
          })}
        </div>
        <div className={s.heading}>
          <h2>Your agents</h2>
          <button type="button" className={s.link} onClick={() => router.push(path + "workforce/catalogue")}>Browse catalogue <ArrowUpRight size={15}/></button>
        </div>
        {workforceStatus === "failed" ? (
          <p className={s.empty} role="alert">
            Couldn’t load agents.{" "}
            <button type="button" className={s.link} onClick={() => void useNexus.getState().loadWorkforce(workspaceId)}>Retry</button>
          </p>
        ) : workforceStatus === "loading" && !agents.length ? <p className={s.empty} role="status">Loading agents…</p>
          : agents.length ? <div className={s.grid}>
          {agents.map(agent => <button type="button" className={s.card} key={agent.id} onClick={() => select(agent.id)}>
            <Bot aria-hidden="true"/>
            <span>{agent.displayName || agent.name}<small>{agent.status === "PAUSED" ? "Paused" : agent.role}</small></span>
            <ArrowUpRight aria-hidden="true"/>
          </button>)}
        </div> : <p className={s.empty}>You can add an agent from the catalogue.</p>}
        <div className={s.brief}><TodayBriefCard key={workspaceId} workspaceId={workspaceId}/></div>
      </>}
    </section>
  );
}
