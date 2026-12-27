"use client";

import type { BoardroomNumber } from "@/lib/nexus/boardroom/rules";
import { muted } from "./styles";

/** The user's own NEXUS numbers, with where each came from. Missing ones say "unknown", never a guess. */
export default function NumbersTable({ numbers }: { numbers: BoardroomNumber[] }) {
  if (numbers.length === 0) return <p style={muted}>No NEXUS numbers were used.</p>;
  return (
    <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0, display: "grid", gap: "8px" }}>
      {numbers.map((n) => (
        <li key={n.id} style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "baseline", fontSize: "13px" }}>
          <span style={{ color: "#cbd5e1", minWidth: 0, flex: "1 1 200px" }}>{n.label}</span>
          <span style={{ color: n.value ? "#f8fafc" : "#fbbf24", fontWeight: 600, flex: "1 1 160px" }}>{n.value ?? "unknown"}</span>
          <span style={{ ...muted, margin: 0, flex: "1 1 100%" }}>{n.source}</span>
        </li>
      ))}
    </ul>
  );
}
