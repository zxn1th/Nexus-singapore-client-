"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { NeuralEdge, NeuralNode, Vec3 } from "@/lib/nexus/types";
import { colors, frame } from "./neuralGeometry";

// The camera, node labels, meshes and links use the same visual time. Cap long
// gaps so the whole graph does not jump when the browser resumes after idle.
export class Expansion {
  value = 1;
  elapsed = 0;
  start(animate: boolean) {
    this.value = animate ? 0 : 1;
  }
  advance(delta: number, reduced: boolean) {
    if (!reduced) this.elapsed += delta;
    this.value = reduced ? 1 : Math.min(1, this.value + delta * 0.78);
  }
}
export const receivedSignals = new Map<string, number>();
export function makeCurve(
  source: { position: Vec3 },
  target: { position: Vec3 },
) {
  const start = new THREE.Vector3(...source.position),
    end = new THREE.Vector3(...target.position);
  const direction = end.clone().sub(start).normalize();
  start.addScaledVector(direction, 0.12);
  end.addScaledVector(direction, -0.055);
  const basis = frame(direction),
    side = end.x > start.x ? 1 : -1,
    distance = start.distanceTo(end);
  const c1 = start
    .clone()
    .lerp(end, 0.33)
    .addScaledVector(basis.u, Math.min(0.68, distance * 0.15) * side)
    .addScaledVector(basis.v, 0.38);
  const c2 = start
    .clone()
    .lerp(end, 0.71)
    .addScaledVector(basis.u, -0.23 * side)
    .addScaledVector(basis.v, -0.2);
  return new THREE.CubicBezierCurve3(start, c1, c2, end);
}
function bundle(curve: THREE.CubicBezierCurve3, count: number) {
  const steps = 42;
  const positions = new Float32Array(count * steps * 6),
    progress = new Float32Array(count * steps * 2);
  const p = new THREE.Vector3(),
    tangent = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    curve.getPoint(t, p);
    const { u, v } = frame(curve.getTangent(t, tangent));
    const fan = 0.056 + 0.095 * Math.pow(Math.abs(t - 0.5) * 2, 3);
    for (let strand = 0; strand < count; strand++) {
      const angle = (strand / count) * Math.PI * 2;
      const shift =
        Math.cos(angle) * fan +
        Math.sin(t * 9 + strand * 1.3) * 0.007 * Math.sin(t * Math.PI);
      const depth = Math.sin(angle) * fan * 0.7;
      const base = strand * steps * 2;
      for (
        let j = base + Math.max(0, i * 2 - 1);
        j <= base + Math.min(steps * 2 - 1, i * 2);
        j++
      ) {
        positions[j * 3] = p.x + u.x * shift + v.x * depth;
        positions[j * 3 + 1] = p.y + u.y * shift + v.y * depth;
        positions[j * 3 + 2] = p.z + u.z * shift + v.z * depth;
        progress[j] = t;
      }
    }
  }
  return { positions, progress };
}
export function NeuralLink({
  edge,
  source,
  target,
  dim = false,
  motion = true,
  expanded,
  origin,
}: {
  edge: NeuralEdge;
  source: NeuralNode;
  target: NeuralNode;
  dim?: boolean;
  motion?: boolean;
  expanded?: Expansion;
  origin?: THREE.Vector3;
}) {
  const material = useRef<THREE.ShaderMaterial>(null),
    packets = useRef<THREE.Points>(null),
    started = useRef<number | null>(null),
    prev = useRef(edge.status),
    cycle = useRef(-1),
    offset = useRef(0),
    previousDirection = useRef(edge.direction);
  const [ax, ay, az] = source.position,
    [bx, by, bz] = target.position;
  const { curve, collapsed, geometry } = useMemo(() => {
    const start: Vec3 = [ax, ay, az],
      end: Vec3 = [bx, by, bz];
    const curve = makeCurve({ position: start }, { position: end });
    const initial = (position: Vec3, type: string) => ({
      position:
        !origin || type === "nexus_core"
          ? position
          : (origin
              .clone()
              .lerp(new THREE.Vector3(...position), 0.035)
              .toArray() as Vec3),
    });
    const collapsed = origin
      ? makeCurve(initial(start, source.type), initial(end, target.type))
      : curve;
    const strands = edge.type === "connector" ? 6 : 8;
    const b = bundle(curve, strands),
      c = collapsed === curve ? b : bundle(collapsed, strands);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(b.positions, 3),
    );
    geometry.setAttribute(
      "aCollapsed",
      new THREE.BufferAttribute(c.positions, 3),
    );
    geometry.setAttribute(
      "aProgress",
      new THREE.BufferAttribute(b.progress, 1),
    );
    return { curve, collapsed, geometry };
  }, [ax, ay, az, bx, by, bz, source.type, target.type, origin, edge.type]);
  const packetGeometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(27), 3),
    );
    g.setAttribute(
      "aSize",
      new THREE.Float32BufferAttribute(
        [3.2, 1.7, 1.5, 1.3, 1.1, 1, 0.8, 0.7, 0.6],
        1,
      ),
    );
    g.setAttribute(
      "aAlpha",
      new THREE.Float32BufferAttribute(
        [1, 0.55, 0.4, 0.28, 0.2, 0.14, 0.1, 0.07, 0.04],
        1,
      ),
    );
    return g;
  }, []);
  const active = edge.status === "active",
    waiting = edge.status === "waiting",
    color = colors[source.id] ?? colors[target.id] ?? colors.core;
  const uniforms = useMemo(
    () => ({
      uExpansion: { value: expanded?.value ?? 1 },
      uOpacity: { value: dim ? 0.012 : 0.026 },
      uColor: { value: new THREE.Color(color) },
      uHead: { value: -2 },
      uActive: { value: active ? 1 : 0 },
    }),
    [dim, active, color, expanded],
  );
  const p = useMemo(() => new THREE.Vector3(), []),
    c = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => packetGeometry.dispose(), [packetGeometry]);
  useFrame(({ clock }) => {
    const time = expanded?.elapsed ?? clock.elapsedTime;
    if (
      prev.current !== edge.status ||
      started.current === null ||
      previousDirection.current !== edge.direction
    ) {
      offset.current =
        prev.current === "waiting" && edge.status === "active" ? 0.57 : 0;
      started.current = time;
      prev.current = edge.status;
      previousDirection.current = edge.direction;
      cycle.current = -1;
    }
    const elapsed = time - started.current,
      travel = motion ? elapsed * edge.pulseSpeed : 0.57;
    let head = waiting ? Math.min(0.57, travel) : (travel + offset.current) % 1;
    if (edge.direction === "return") head = 1 - head;
    if (material.current) {
      material.current.uniforms.uExpansion.value = expanded?.value ?? 1;
      material.current.uniforms.uHead.value = head;
    }
    if (packets.current) {
      packets.current.visible = active || waiting;
      if (!packets.current.visible) return;
      const attribute = packetGeometry.getAttribute(
        "position",
      ) as THREE.BufferAttribute;
      for (let i = 0; i < 9; i++) {
        const t = THREE.MathUtils.clamp(
          head + (edge.direction === "return" ? 1 : -1) * i * 0.008,
          0,
          1,
        );
        curve.getPoint(t, p);
        collapsed.getPoint(t, c);
        p.lerp(c, 1 - (expanded?.value ?? 1));
        attribute.setXYZ(i, p.x, p.y, p.z);
      }
      attribute.needsUpdate = true;
      const newCycle = Math.floor(travel);
      if (
        active &&
        (edge.direction === "return" ? head < 0.08 : head > 0.92) &&
        newCycle !== cycle.current
      ) {
        cycle.current = newCycle;
        receivedSignals.set(
          edge.direction === "return" ? source.id : target.id,
          time,
        );
      }
    }
  });
  return (
    <group>
      <lineSegments geometry={geometry}>
        <shaderMaterial
          ref={material}
          uniforms={uniforms}
          vertexShader={`attribute vec3 aCollapsed;attribute float aProgress;uniform float uExpansion;varying float vProgress;void main(){vProgress=aProgress;gl_Position=projectionMatrix*modelViewMatrix*vec4(mix(aCollapsed,position,uExpansion),1.);}`}
          fragmentShader={`uniform vec3 uColor;uniform float uOpacity;uniform float uHead;uniform float uActive;varying float vProgress;void main(){float packet=exp(-pow((vProgress-uHead)*100.,2.));gl_FragColor=vec4(uColor,uOpacity+packet*uActive*.24);}`}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </lineSegments>
      <points ref={packets} geometry={packetGeometry}>
        <shaderMaterial
          uniforms={{
            uColor: { value: new THREE.Color(waiting ? "#e3b97e" : color) },
          }}
          vertexShader={`attribute float aSize;attribute float aAlpha;varying float vAlpha;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vAlpha=aAlpha;gl_PointSize=aSize*15./-mv.z;gl_Position=projectionMatrix*mv;}`}
          fragmentShader={`uniform vec3 uColor;varying float vAlpha;void main(){float r=length(gl_PointCoord-.5);if(r>.5)discard;gl_FragColor=vec4(mix(uColor,vec3(.98),.25),exp(-r*r*20.)*vAlpha);}`}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
