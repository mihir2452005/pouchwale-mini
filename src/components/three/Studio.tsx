"use client";

import { Environment, Lightformer } from "@react-three/drei";
import * as THREE from "three";

/**
 * Studio lighting shared by every pouch canvas: a key light, a soft fill, and a small set of light panels
 * rendered once into an environment map so gloss film has something to reflect. No HDR file is downloaded.
 */
export default function Studio() {
  return (
    <>
      <ambientLight intensity={0.8} />
      <directionalLight position={[-7, 5, 4]} intensity={3.2} color="#fff6e6" />
      <directionalLight position={[6, -1, 4]} intensity={0.5} />
      <Environment resolution={256} frames={1}>
        <mesh scale={40}>
          <sphereGeometry args={[1, 16, 16]} />
          <meshBasicMaterial color="#3c3c3c" side={THREE.BackSide} />
        </mesh>
        <Lightformer form="rect" intensity={5} position={[0, 6, 3]} rotation-x={Math.PI / 2} scale={[10, 3, 1]} />
        <Lightformer form="rect" intensity={3} position={[-6, 1, 4]} rotation-y={Math.PI / 2.4} scale={[2, 8, 1]} />
        <Lightformer form="rect" intensity={2} position={[6, 0, 4]} rotation-y={-Math.PI / 2.4} scale={[1.5, 7, 1]} />
        <Lightformer form="rect" intensity={1.5} position={[0, -1, -7]} scale={[8, 5, 1]} />
      </Environment>
    </>
  );
}
