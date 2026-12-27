"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Pause } from "lucide-react";
import * as THREE from "three";
import { useNexus } from "@/lib/nexus/store";
import { buildGraph, CO_NEURAL_CORES } from "@/lib/nexus/seed";
import type { NeuralNode } from "@/lib/nexus/types";
import { CoreStructure } from "./CoreStructure";
import {
  Expansion,
  makeCurve,
  NeuralLink,
  receivedSignals,
} from "./NeuralLink";
import { NeuralAtmosphere } from "./NeuralAtmosphere";
import { CommandPacket } from "./CommandPacket";
import { colors } from "./neuralGeometry";
import type { Morphology } from "./neuralGeometry";
import { mapWorkspacesToSpatial } from "@/lib/workspaces/graph";
import { FrameSchedule, type SceneQuality } from "./FrameSchedule";
type Graph = ReturnType<typeof buildGraph>;
type LabelRefs = MutableRefObject<Map<string, HTMLDivElement>>;
const nodeSize = (node: NeuralNode) =>
  node.type === "nexus_core"
    ? 1.05
    : node.type === "co_core"
      ? 0.52
      : node.type === "workspace"
        ? 0.67
        : node.type === "connector"
          ? 0.1
          : node.type === "approval"
            ? 0.055
            : node.id === "operations"
              ? 0.37
              : node.id === "finance"
                ? 0.38
                : 0.34;
function localPosition(
  node: NeuralNode,
  expanded: Expansion,
  origin: THREE.Vector3 | null,
  out: THREE.Vector3,
  time: number = 0,
  reduced: boolean = false,
) {
  out.set(...node.position);
  if (!reduced && time > 0) {
    if (node.type === "co_core") {
      const t = time * 0.42;
      const seed =
        Math.max(
          0,
          CO_NEURAL_CORES.findIndex((c) => c.id === node.id),
        ) * 1.05;
      out.x +=
        Math.sin(t * 0.85 + seed) * 0.58 +
        Math.sin(t * 1.6 + seed * 1.5) * 0.16;
      out.y +=
        Math.cos(t * 0.95 + seed) * 0.48 +
        Math.sin(t * 1.8 + seed * 2.0) * 0.14;
      out.z += Math.sin(t * 0.72 + seed) * 0.38;
    } else if (node.type === "nexus_core") {
      out.x += Math.sin(time * 0.35) * 0.12;
      out.y += Math.cos(time * 0.42) * 0.14;
    }
  }
  if (origin && node.type !== "nexus_core" && node.type !== "co_core")
    out.lerp(origin, 0.965 * (1 - expanded.value));
  return out;
}
function CameraRig({
  expanded,
  workspaceId,
  reduced,
}: {
  expanded: Expansion;
  workspaceId: string | null;
  reduced: boolean;
}) {
  const { camera, size, pointer } = useThree(),
    panel = useNexus((s) => s.panel),
    selected = useNexus((s) => s.selectedId);
  const desired = useMemo(
    () =>
      new THREE.Vector3(
        panel && panel !== "approvals" ? 2.25 : workspaceId ? 0.2 : 0,
        workspaceId ? 0.08 : 0.25,
        size.width / size.height < 1.45 ? 17 : workspaceId ? 13.5 : 15.3,
      ),
    [panel, workspaceId, size.width, size.height],
  );
  const target = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    expanded.start(!!workspaceId && !reduced);
  }, [workspaceId, expanded, reduced]);
  useFrame((_, delta) => {
    delta = Math.min(delta, 0.08);
    expanded.advance(delta, reduced);
    target.set(
      desired.x +
        (reduced ? 0 : pointer.x * 0.12) +
        (selected && panel !== "approvals" ? 0.1 : 0),
      desired.y + (reduced ? 0 : pointer.y * 0.065),
      desired.z,
    );
    camera.position.lerp(target, reduced ? 1 : 1 - Math.exp(-delta * 3.1));
    camera.updateMatrixWorld();
  }, -1);
  return null;
}
function LabelProjector({
  nodes,
  refs,
  expanded,
  origin,
  shell,
  tether,
  reduced,
}: {
  reduced: boolean;
  nodes: NeuralNode[];
  refs: LabelRefs;
  expanded: Expansion;
  origin: THREE.Vector3 | null;
  shell: MutableRefObject<HTMLDivElement | null>;
  tether: MutableRefObject<SVGPathElement | null>;
}) {
  const selected = useNexus((s) => s.selectedId),
    panel = useNexus((s) => s.panel);
  const { camera, size } = useThree(),
    position = useMemo(() => new THREE.Vector3(), []);
  useFrame(() =>
    nodes.forEach((node) => {
      if (node.type === "approval" && shell.current) {
        localPosition(
          node,
          expanded,
          origin,
          position,
          expanded.elapsed,
          reduced,
        ).project(camera);
        const surface = shell.current.closest(
          ".world-shell",
        ) as HTMLElement | null;
        surface?.style.setProperty(
          "--checkpoint-x",
          `${((position.x + 1) * size.width) / 2}px`,
        );
        surface?.style.setProperty(
          "--checkpoint-y",
          `${80 + ((1 - position.y) * size.height) / 2}px`,
        );
      }
      if (node.id === selected && tether.current && panel !== "approvals") {
        localPosition(
          node,
          expanded,
          origin,
          position,
          expanded.elapsed,
          reduced,
        ).project(camera);
        const x = ((position.x + 1) * size.width) / 2,
          y = ((1 - position.y) * size.height) / 2,
          target = size.width - (size.width > 1600 ? 425 : 390);
        tether.current.setAttribute(
          "d",
          `M ${x} ${y} C ${x + 65} ${y}, ${target - 70} 92, ${target} 92`,
        );
      }
      const el = refs.current.get(node.id);
      if (!el || el.hidden) return;
      localPosition(
        node,
        expanded,
        origin,
        position,
        expanded.elapsed,
        reduced,
      );
      position.y -=
        node.type === "nexus_core"
          ? 1.0
          : node.type === "workspace"
            ? 0.88
            : node.type === "co_core"
              ? 0.48
              : node.type === "connector"
                ? 0.18
                : 0.54;
      position.project(camera);
      const transform = `translate3d(${Math.round(((position.x + 1) * size.width) / 2)}px,${Math.round(((1 - position.y) * size.height) / 2)}px,0) translate(-50%,0)`;
      if (el.style.transform !== transform) el.style.transform = transform;
      const reveal = String(
        origin && node.type !== "nexus_core" && node.type !== "co_core"
          ? Math.max(0, (expanded.value - 0.45) / 0.55)
          : 1,
      );
      if (el.style.getPropertyValue("--reveal") !== reveal)
        el.style.setProperty("--reveal", reveal);
    }),
  );
  return null;
}

function Node({
  node,
  dim,
  hovered,
  onHover,
  expanded,
  origin,
  reduced,
  quality,
}: {
  reduced: boolean;
  quality: SceneQuality;
  node: NeuralNode;
  dim: boolean;
  hovered: boolean;
  onHover: (id: string | null) => void;
  expanded: Expansion;
  origin: THREE.Vector3 | null;
}) {
  const group = useRef<THREE.Group>(null),
    select = useNexus((s) => s.selectNode),
    selected = useNexus((s) => s.selectedId === node.id);
  const position = useMemo(() => new THREE.Vector3(), []),
    checkpoint = node.type === "approval",
    connector = node.type === "connector",
    isCoCore = node.type === "co_core";
  const agentKey = node.metadata?.agentKey || node.id;
  const agentMorphology: Morphology =
    agentKey === "executive_assistant"
      ? "assistant"
      : agentKey === "personal_finance"
        ? "personal-finance"
        : agentKey === "travel_planning"
          ? "travel"
          : agentKey === "daily_life"
            ? "daily-life"
            : (agentKey as Morphology);
  const detail: Morphology =
    node.type === "nexus_core" || isCoCore
      ? "core"
      : node.type === "workspace"
        ? "workspace"
        : connector
          ? "connector"
          : agentMorphology;
  const [receiving, setReceiving] = useState(false),
    last = useRef(false);
  useFrame(() => {
    if (group.current) {
      localPosition(
        node,
        expanded,
        origin,
        position,
        expanded.elapsed,
        reduced,
      );
      group.current.position.copy(position);
      if (isCoCore && !reduced) {
        const t = expanded.elapsed * 0.28;
        const seed = node.id.charCodeAt(node.id.length - 1);
        group.current.rotation.y = Math.sin(t + seed) * 0.24;
        group.current.rotation.z = Math.cos(t * 0.8 + seed) * 0.16;
      }
      group.current.scale.setScalar(
        origin && node.type !== "nexus_core" && node.type !== "co_core"
          ? 0.15 + 0.85 * expanded.value
          : 1,
      );
    }
    const signal = receivedSignals.get(node.id),
      incoming =
        signal !== undefined &&
        expanded.elapsed - signal >= 0 &&
        expanded.elapsed - signal < 1.2;
    if (incoming !== last.current) {
      last.current = incoming;
      setReceiving(incoming);
    }
  });
  const isPaused = node.metadata?.status === "PAUSED";
  const nodeColor =
    node.metadata?.color ||
    colors[agentKey] ||
    colors[node.id] ||
    (node.metadata?.type === "PERSONAL" ? "#789fc4" : "#797cce");
  const intensity = isPaused
    ? 0.35
    : dim
      ? 0.24
      : hovered || selected
        ? 1.35
        : connector
          ? 0.5
          : isCoCore
            ? 1.15
            : 1;
  return (
    <group
      ref={group}
      position={node.position}
      onClick={(e) => {
        e.stopPropagation();
        select(node.id);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover(node.id);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        onHover(null);
        document.body.style.cursor = "";
      }}
    >
      {checkpoint ? (
        <mesh rotation={[0, 0, Math.PI / 4]}>
          <planeGeometry args={[0.1, 0.1]} />
          <meshBasicMaterial
            color="#dfb271"
            transparent
            opacity={0.9}
            side={THREE.DoubleSide}
          />
        </mesh>
      ) : (
        <CoreStructure
          animation={expanded}
          size={nodeSize(node)}
          detail={detail}
          identity={agentKey}
          intensity={intensity}
          active={
            !isPaused && (node.status === "active" || receiving || isCoCore)
          }
          motion={!reduced}
          quality={quality}
          color={nodeColor}
        />
      )}
      <mesh>
        <boxGeometry
          args={
            node.type === "nexus_core"
              ? [1.2, 1.8, 1]
              : checkpoint
                ? [0.3, 0.3, 0.3]
                : connector
                  ? [0.25, 0.25, 0.25]
                  : isCoCore
                    ? [0.6, 0.6, 0.6]
                    : [0.9, 1, 0.7]
          }
        />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}
function NodeLabel({
  node,
  dim,
  hovered,
  visible,
  refs,
  onHover,
}: {
  node: NeuralNode;
  dim: boolean;
  hovered: boolean;
  visible: boolean;
  refs: LabelRefs;
  onHover: (id: string | null) => void;
}) {
  const select = useNexus((s) => s.selectNode),
    selected = useNexus((s) => s.selectedId === node.id);
  const core = node.type === "nexus_core",
    isCoCore = node.type === "co_core",
    workspace = node.type === "workspace",
    connector = node.type === "connector",
    checkpoint = node.type === "approval",
    isAgent = node.type === "agent";
  const wsType = node.metadata?.type === "PERSONAL" ? "Personal" : "Business";
  const wsRole = node.metadata?.role ? ` · ${node.metadata.role}` : "";
  const isPaused = node.metadata?.status === "PAUSED";
  const status = core
    ? "Click to chat"
    : isCoCore
      ? node.metadata?.role || "Co-Core"
      : workspace
        ? `${wsType} workspace${wsRole}`
        : isAgent
          ? isPaused
            ? "Paused"
            : hovered || selected
              ? "Standby"
              : ""
          : connector
            ? "Source"
            : node.status === "waiting"
              ? "Approval required"
              : "";
  return (
    <div
      hidden={!visible}
      className={`projected-label ${dim ? "receded" : ""}`}
      ref={(el) => {
        if (el) refs.current.set(node.id, el);
        else refs.current.delete(node.id);
      }}
    >
      <button
        className={`node-label ${core ? "core-label" : ""} ${isCoCore ? "co-core-label" : ""} ${workspace ? "workspace-label" : ""} ${connector ? "connector-label" : ""} ${checkpoint ? "checkpoint-label" : ""} ${selected || hovered ? "selected" : ""}`}
        onMouseEnter={() => onHover(node.id)}
        onMouseLeave={() => onHover(null)}
        onFocus={() => onHover(node.id)}
        onBlur={() => onHover(null)}
        onClick={() => select(node.id)}
        aria-label={`${node.label}${status ? `, ${status}` : ""}`}
      >
        <span className="node-name">
          {checkpoint && <Pause size={10} />}
          <i
            className="label-tether"
            style={
              node.metadata?.color
                ? {
                    background: node.metadata.color,
                    boxShadow: `0 0 6px ${node.metadata.color}`,
                  }
                : undefined
            }
          />
          {node.label}
        </span>
        {status && (
          <span className={`node-status ${isPaused ? "amber-text" : ""}`}>
            {status}
          </span>
        )}
      </button>
    </div>
  );
}
function TaskCluster({
  expanded,
  graph,
  reduced,
  quality,
}: {
  expanded: Expansion;
  graph: Graph;
  reduced: boolean;
  quality: SceneQuality;
}) {
  const execution = useNexus((s) => s.execution);
  if (
    !execution ||
    execution.agentIds.length < 3 ||
    ["complete", "rejected", "review"].includes(execution.phase)
  )
    return null;
  const task: NeuralNode = {
    id: "task",
    type: "agent",
    workspaceId: execution.workspaceId,
    label: "Active mission",
    position: [0.4, -0.5, 1.4],
    status: "active",
    priority: 2,
  };
  return (
    <>
      <group position={task.position}>
        <CoreStructure
          animation={expanded}
          quality={quality}
          detail="task"
          identity="task"
          size={0.2}
          intensity={0.42}
          active
          motion={!reduced}
        />
      </group>
      {graph.nodes
        .filter((n) => execution.agentIds.includes(n.id))
        .map((n) => (
          <NeuralLink
            key={n.id}
            expanded={expanded}
            source={n}
            target={task}
            dim
            motion={!reduced}
            edge={{
              id: `${n.id}:task`,
              sourceId: n.id,
              targetId: "task",
              type: "execution",
              direction: execution.phase === "returning" ? "return" : "forward",
              status: "active",
              activityLevel: 1,
              pulseSpeed: 0.26,
              priority: 2,
            }}
          />
        ))}
    </>
  );
}
function World({
  graph,
  refs,
  busy,
  focus,
  hovered,
  onHover,
  reduced,
  expanded,
  origin,
  shell,
  workspaceId,
  tether,
  quality,
}: {
  quality: SceneQuality;
  graph: Graph;
  refs: LabelRefs;
  busy: boolean;
  focus: string | null;
  hovered: string | null;
  onHover: (id: string | null) => void;
  reduced: boolean;
  expanded: Expansion;
  origin: THREE.Vector3 | null;
  shell: MutableRefObject<HTMLDivElement | null>;
  workspaceId: string | null;
  tether: MutableRefObject<SVGPathElement | null>;
}) {
  return (
    <>
      <fogExp2 attach="fog" args={["#06070b", 0.025]} />
      <CameraRig
        expanded={expanded}
        workspaceId={workspaceId}
        reduced={reduced}
      />
      {quality === "high" && <NeuralAtmosphere />}
      <LabelProjector
        reduced={reduced}
        nodes={graph.nodes}
        refs={refs}
        expanded={expanded}
        origin={origin}
        shell={shell}
        tether={tether}
      />
      {graph.edges.map((edge) => (
        <NeuralLink
          key={edge.id}
          edge={edge}
          source={graph.nodes.find((n) => n.id === edge.sourceId)!}
          target={graph.nodes.find((n) => n.id === edge.targetId)!}
          dim={
            (!!focus && edge.sourceId !== focus && edge.targetId !== focus) ||
            (busy && edge.status === "idle")
          }
          motion={!reduced}
          expanded={expanded}
          origin={origin ?? undefined}
        />
      ))}
      {graph.nodes.map((node) => (
        <Node
          quality={quality}
          reduced={reduced}
          key={node.id}
          node={node}
          dim={
            !!focus &&
            node.id !== focus &&
            node.id !== "core" &&
            !graph.edges.some(
              (e) =>
                (e.sourceId === focus && e.targetId === node.id) ||
                (e.targetId === focus && e.sourceId === node.id),
            )
          }
          hovered={hovered === node.id}
          onHover={onHover}
          expanded={expanded}
          origin={origin}
        />
      ))}
      <TaskCluster
        expanded={expanded}
        quality={quality}
        graph={graph}
        reduced={reduced}
      />
      {busy && !reduced && <CommandPacket />}
    </>
  );
}
export default function SpatialCanvas({
  quality,
  reduced,
  onSlow,
  onUnavailable,
}: {
  quality: SceneQuality;
  reduced: boolean;
  onSlow: () => void;
  onUnavailable: () => void;
}) {
  const workspaceId = useNexus((s) => s.workspaceId),
    approval = useNexus((s) => s.approval),
    execution = useNexus((s) => s.execution),
    selectedId = useNexus((s) => s.selectedId),
    disabled = useNexus((s) => s.disabledAgents);
  const realWorkspaces = useNexus((s) => s.workspaces);
  const realWorkforce = useNexus((s) => s.workforce);
  const spatialWorkspaces = useMemo(
    () => mapWorkspacesToSpatial(realWorkspaces),
    [realWorkspaces],
  );
  const refs = useRef(new Map<string, HTMLDivElement>()),
    shell = useRef<HTMLDivElement>(null),
    tether = useRef<SVGPathElement>(null),
    panel = useNexus((s) => s.panel),
    expanded = useMemo(() => new Expansion(), []),
    [hovered, setHovered] = useState<string | null>(null);
  const origin = useMemo(() => {
    if (!workspaceId) return null;
    const found = spatialWorkspaces.find((w) => w.id === workspaceId);
    return found ? new THREE.Vector3(...found.position) : null;
  }, [workspaceId, spatialWorkspaces]);
  const graph = useMemo(() => {
    const graph = buildGraph(
      workspaceId,
      approval,
      execution?.activeEdgeIds ?? [],
      execution?.phase === "returning",
      disabled,
      spatialWorkspaces,
      realWorkforce,
    );
    // Do not show fictional workspace buttons when the user's list is empty.
    if (!workspaceId && !spatialWorkspaces.length) {
      graph.nodes = graph.nodes.filter((node) => node.type !== "workspace");
      graph.edges = [];
    }
    const source = graph.nodes.find((n) => n.id === "finance"),
      target = graph.nodes.find((n) => n.id === "xero"),
      checkpoint = graph.nodes.find((n) => n.type === "approval");
    if (source && target && checkpoint)
      checkpoint.position = makeCurve(source, target).getPoint(0.57).toArray();
    if (execution?.phase === "review")
      graph.nodes.find((n) => n.id === "core")!.status = "waiting";
    if (execution?.phase === "retrieving")
      graph.edges.forEach((edge) => {
        if (execution.activeEdgeIds.includes(edge.id)) edge.status = "active";
      });
    return graph;
  }, [
    workspaceId,
    approval,
    execution,
    disabled,
    spatialWorkspaces,
    realWorkforce,
  ]);
  useEffect(() => {
    receivedSignals.clear();
    return () => {
      receivedSignals.clear();
      document.body.style.cursor = "";
    };
  }, []);
  const focus = selectedId ?? hovered,
    busy =
      !!execution &&
      !["complete", "idle", "rejected"].includes(execution.phase);
  const constrained = quality === "performance";
  const dpr = quality === "high" ? 1.5 : quality === "balanced" ? 1.2 : 1;
  return (
    <div
      ref={shell}
      className="neural-canvas"
      aria-label="Three dimensional neural ecosystem"
    >
      <Canvas
        frameloop="demand"
        dpr={[1, dpr]}
        camera={{ position: [0, 0.25, 15.3], fov: 43, near: 0.1, far: 75 }}
        gl={{
          antialias: !constrained,
          alpha: true,
          powerPreference: "low-power",
          failIfMajorPerformanceCaveat: true,
        }}
        raycaster={{
          params: {
            Mesh: {},
            LOD: {},
            Sprite: {},
            Line: { threshold: 0.035 },
            Points: { threshold: 0.05 },
          },
        }}
      >
        <FrameSchedule
          busy={busy && execution?.phase !== "review"}
          quality={quality}
          reduced={reduced}
          onSlow={onSlow}
          onUnavailable={onUnavailable}
        />
        <World
          quality={quality}
          graph={graph}
          refs={refs}
          busy={busy}
          focus={focus}
          hovered={hovered}
          onHover={setHovered}
          reduced={reduced}
          expanded={expanded}
          origin={origin}
          shell={shell}
          workspaceId={workspaceId}
          tether={tether}
        />
      </Canvas>
      {selectedId && panel && panel !== "approvals" && (
        <svg className="context-tether" aria-hidden="true">
          <path ref={tether} />
        </svg>
      )}
      <div className="node-label-layer">
        {graph.nodes.map((node) => (
          <NodeLabel
            key={node.id}
            node={node}
            refs={refs}
            onHover={setHovered}
            hovered={hovered === node.id}
            visible={
              node.id === "core" ||
              node.type === "co_core" ||
              node.type === "workspace" ||
              node.status === "active" ||
              selectedId === node.id ||
              hovered === node.id ||
              (execution?.agentIds?.includes(node.id) ?? false) ||
              (execution?.agentIds?.includes(node.metadata?.agentKey ?? "") ??
                false)
            }
            dim={!!focus && node.id !== focus && node.id !== "core"}
          />
        ))}
      </div>
    </div>
  );
}
