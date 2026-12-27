import { notFound } from "next/navigation";
import { ArrowRight, FileCheck2, Files, ListChecks, LockKeyhole } from "lucide-react";
import { localMode, pilotOn } from "@/lib/nexus/immigration/policy";
import s from "./demo.module.css";

export const dynamic = "force-dynamic";

function Waterfront() {
  return <svg aria-hidden="true" className={s.city} viewBox="0 0 560 210" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
    <circle cx="377" cy="88" r="75" fill="#20485a" stroke="none"/>
    <g stroke="#4e8d98">
      <path d="M0 157h21V99h21v58h7V82h23v75h6V56h23v101h5V73h20v84h8v-45h26v45h10V94h20v63m239 0V97h21v60h15v-42h25v42h13V78h24v79h33"/>
      <path d="M89 56V28M50 132h20M50 123h20M80 90h20M80 80h20M80 70h20m411 20h15m-15 10h15m-15 10h15"/>
    </g>
    <path d="M206 157q24-44 15-103h31l6 103m18 0q20-47 12-103h33l6 103m17 0q17-49 11-103h32l6 103M187 39q108 10 243-6-7 19-37 21H220q-27 0-33-15Z" fill="#123249"/>
    <path d="M236 55q7 56-8 102m74-102q6 56-6 102m73-102q5 56-5 102M0 157h560m-527 14h148m140 0h210M92 185h266m40 0h56M186 198h66"/>
    <path d="M121 157q-19-6-27-34 25 3 35 16-4-17 10-37 17 18 13 36 15-16 40-17-5 22-29 36Z" fill="#163950"/>
    <path d="m411 157 36-73 33 73m-76-73h85m-43-43v86m-30-73 60 60m-60 0 60-60" stroke="#73b8bb"/>
    <circle cx="446" cy="84" r="43"/><circle cx="446" cy="84" r="37"/>
  </svg>;
}

export default function Demo() {
  if (!pilotOn() || !localMode() || process.env.NEXUS_CASE_DEMO !== "1") notFound();
  return <main className={s.entry}>
    <div className={s.frame}>
      <section className={s.intro}>
        <div className={s.brand}><span aria-hidden="true"/>Nexus</div>
        <p>Singapore · PR preparation</p>
        <h1>Immigration workspace</h1>
        <Waterfront/>
      </section>
      <section className={s.details}>
        <span className={s.local}><LockKeyhole size={14}/>Local demo</span>
        <h2>Review a sample case</h2>
        <p>Follow an individual Employment Pass holder’s case from the first request to the review pack.</p>
        <ol>
          <li><ListChecks/>Confirm the document checklist</li>
          <li><Files/>Collect and compare the sample files</li>
          <li><FileCheck2/>Resolve discrepancies and export</li>
        </ol>
        <form method="post" action="/api/demo">
          <button type="submit">Sign in to synthetic demo <ArrowRight size={18}/></button>
        </form>
        <small>Use fictional details only. Reminders stay in the test inbox. Nothing is submitted to ICA.</small>
      </section>
    </div>
  </main>;
}
