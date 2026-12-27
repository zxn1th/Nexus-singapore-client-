"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useNexus } from "@/lib/nexus/store";
export function CommandPacket() {
  const execution = useNexus((s) => s.execution),
    reduced = useNexus((s) => s.reducedMotion),
    packets = useRef<THREE.Points>(null),
    start = useRef(0),
    last = useRef<string | null>(null);
  const path = useMemo(
    () =>
      new THREE.CubicBezierCurve3(
        new THREE.Vector3(0, -4.7, 1.8),
        new THREE.Vector3(-0.6, -3.1, 2),
        new THREE.Vector3(-1.6, -1.2, 1.3),
        new THREE.Vector3(-1.15, 0.35, 0.4),
      ),
    [],
  );
  const geometry = useMemo(() => {
      const g = new THREE.BufferGeometry();
      g.setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(24), 3),
      );
      return g;
    }, []),
    point = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(({ clock }) => {
    if (last.current !== execution?.id) {
      last.current = execution?.id ?? null;
      start.current = clock.elapsedTime;
    }
    if (!packets.current) return;
    const t = (clock.elapsedTime - start.current) / 1.1;
    packets.current.visible = !!execution && t < 1 && !reduced;
    if (!packets.current.visible) return;
    const attr = geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < 8; i++) {
      path.getPoint(THREE.MathUtils.clamp(t - i * 0.014, 0, 1), point);
      attr.setXYZ(i, point.x, point.y, point.z);
    }
    attr.needsUpdate = true;
  });
  return (
    <points ref={packets} geometry={geometry}>
      <pointsMaterial
        color="#d8cdff"
        size={0.035}
        transparent
        opacity={0.8}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}
