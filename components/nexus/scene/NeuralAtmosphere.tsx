"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { frame, seeded } from "./neuralGeometry";

export function NeuralAtmosphere() {
  const {lines,points,foreground}=useMemo(()=>{
    const random=seeded("nexus-distant-arbors"),positions:number[]=[],dots:number[]=[],near:number[]=[];
    const path=(start:THREE.Vector3,direction:THREE.Vector3,length:number,depth:number)=>{
      const basis=frame(direction),end=start.clone().addScaledVector(direction,length),curve=new THREE.CatmullRomCurve3([start,start.clone().lerp(end,.32).addScaledVector(basis.u,1.2),start.clone().lerp(end,.7).addScaledVector(basis.v,.7),end]);
      for(let k=0;k<3;k++)for(let i=0;i<44;i++)for(const t of [i/44,(i+1)/44])positions.push(...curve.getPoint(t).addScaledVector(basis.u,k*.035).toArray());
      dots.push(...end.toArray());
      if(depth>0)for(const t of [.42,.73])path(curve.getPoint(t),curve.getTangent(t).addScaledVector(basis.u,(random()>.5?1:-1)*.8).normalize(),length*.48,depth-1);
    };
    for(let i=0;i<12;i++)path(new THREE.Vector3((random()-.5)*35,(random()-.5)*20,-8-random()*12),new THREE.Vector3((random()-.5)*2,(random()-.5)*1.5,random()*.3).normalize(),3+random()*6,2);
    for(let i=0;i<240;i++)dots.push((random()-.5)*45,(random()-.5)*25,-5-random()*22);
    const curve=new THREE.CatmullRomCurve3([new THREE.Vector3(-13,-5,4),new THREE.Vector3(-9,-2,3),new THREE.Vector3(-8,1,2.5),new THREE.Vector3(-10,5,1)]);
    for(let k=0;k<7;k++)for(let i=0;i<60;i++)for(const t of [i/60,(i+1)/60])near.push(...curve.getPoint(t).add(new THREE.Vector3(k*.018,0,k*.025)).toArray());
    const g=(p:number[])=>{const result=new THREE.BufferGeometry();result.setAttribute("position",new THREE.Float32BufferAttribute(p,3));return result;};
    return {lines:g(positions),points:g(dots),foreground:g(near)};
  },[]);
  useEffect(()=>()=>{lines.dispose();points.dispose();foreground.dispose();},[lines,points,foreground]);
  return <group><lineSegments geometry={lines}><lineBasicMaterial color="#666d92" transparent opacity={.035} depthWrite={false}/></lineSegments><points geometry={points}><pointsMaterial color="#7a809c" size={.025} transparent opacity={.12} depthWrite={false}/></points><lineSegments geometry={foreground}><lineBasicMaterial color="#656387" transparent opacity={.07} depthWrite={false}/></lineSegments></group>;
}
