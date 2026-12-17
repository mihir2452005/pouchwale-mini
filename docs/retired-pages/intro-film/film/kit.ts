import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { buildPouchGeometry } from "./boxPouch";
import {
  C, artTexture, cartonTextures, flatPouchTexture, floorTextures, grimeTexture, hmiScreen, loadLogo, proofTexture, puffTexture,
  reviewScreen, rollEndTexture, shaftTexture, stampMarkTexture, vestTextures, wallTexture, webTexture, yardTexture,
} from "../textures";

/** Shared materials, textures and geometry for the film. Built once; every mesh reuses them. */

/** real-world sizes, in metres */
export const POUCH = { w: 0.2, h: 0.3, scale: 0.3 / 3.1 };
export const BUNDLE = { w: 0.2, d: 0.3, h: 0.06 };
export const CARTON = { w: 0.6, d: 0.5, h: 0.35 };
export const PALLET = { w: 1.2, d: 1.0, h: 0.144 };

export function createKit() {
  const floor = floorTextures();
  const grime = grimeTexture();
  const carton = cartonTextures();
  const vestO = vestTextures("#ff5a1c"), vestL = vestTextures("#d6ec2b");
  const tex = {
    art: artTexture(), proof: proofTexture(), flat: flatPouchTexture(), mark: stampMarkTexture(),
    web: [1, 2, 3, 4].map(webTexture), wall: wallTexture(), floor: floor.map, floorRough: floor.rough, grime,
    cartonSide: carton.side, cartonTop: carton.top, puff: puffTexture(), shaft: shaftTexture(), yard: yardTexture(),
    hmiPress: hmiScreen("press"), hmiLine: hmiScreen("line"), hmiEngrave: hmiScreen("engrave"),
    rollPrinted: rollEndTexture("#d8d2c4"), rollFoil: rollEndTexture("#b9bec4"),
    vestO: vestO.map, vestORough: vestO.rough, vestL: vestL.map,
  };
  const review = reviewScreen();
  tex.floor.repeat.set(1 / 4, 1 / 4);
  tex.floorRough.repeat.set(1 / 3, 1 / 3);
  tex.wall.repeat.set(1 / 2, 1 / 2);
  tex.grime.repeat.set(0.6, 0.6);
  const engrave = tex.art.clone(); engrave.needsUpdate = true;
  engrave.wrapS = engrave.wrapT = THREE.RepeatWrapping; engrave.repeat.set(6, 1);
  const rollSide = tex.web[3].clone(); rollSide.needsUpdate = true; rollSide.repeat.set(3, 1);

  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  /** industrial paint: slight sheen, worn by the grime map */
  const paint = (color: string, roughness = 0.5, metalness = 0.25) => std({ color, roughness, metalness, map: grime });
  const glossy = (color: string) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.12 });
  const glow = (color: string, intensity: number) => std({ color: "#111", emissive: color, emissiveIntensity: intensity, roughness: 0.4 });
  const skin = (color: string) => std({ color, roughness: 0.62 });
  const cloth = (color: string) => std({ color, roughness: 0.88 });

  const m = {
    // building
    floor: std({ map: tex.floor, roughnessMap: tex.floorRough, roughness: 1, metalness: 0.02, color: "#ffffff" }),
    wall: std({ map: tex.wall, roughness: 0.62, metalness: 0.3 }),
    dado: paint("#3c4650", 0.7, 0.1),
    roof: std({ color: "#2a2d31", roughness: 0.9 }),
    steel: paint("#59626b", 0.55, 0.45),
    skylight: std({ color: "#000", emissive: "#e9f1f7", emissiveIntensity: 2.2 }),
    window: std({ color: "#000", emissive: "#dfe9f0", emissiveIntensity: 1.6 }),
    lamp: std({ color: "#000", emissive: "#fff6e6", emissiveIntensity: 6 }),
    lineYellow: std({ color: "#d9a514", roughness: 0.55 }),
    lineWhite: std({ color: "#d9dbdc", roughness: 0.55 }),
    duct: std({ color: "#b8bec4", roughness: 0.35, metalness: 0.85 }),
    // machines
    machine: paint("#d5d8d3", 0.45, 0.2),
    machineDark: paint("#373d44", 0.5, 0.35),
    accent: paint("#2d5c85", 0.45, 0.25),
    safety: paint("#e2ad1a", 0.45, 0.2),
    red: paint("#b8241c", 0.4, 0.2),
    motor: paint("#5d6b76", 0.5, 0.45),
    chrome: std({ color: "#f2f4f6", metalness: 1, roughness: 0.08 }),
    steelBright: std({ color: "#b9bfc5", metalness: 0.95, roughness: 0.28 }),
    copper: std({ color: "#c57d4b", metalness: 1, roughness: 0.22 }),
    engraved: std({ map: engrave, color: "#c99a7c", metalness: 0.9, roughness: 0.4 }),
    rubber: std({ color: "#1a1b1d", roughness: 0.9 }),
    plastic: std({ color: "#202226", roughness: 0.55 }),
    guard: new THREE.MeshPhysicalMaterial({ color: "#dfe8ec", roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
    lampGreen: glow("#38e07b", 3), lampAmber: glow("#ffb020", 0), lampRed: glow("#ff3b30", 2.5), heat: glow("#ff6a1a", 0),
    hmiPress: std({ color: "#000", emissive: "#ffffff", emissiveMap: tex.hmiPress, emissiveIntensity: 1.1 }),
    hmiLine: std({ color: "#000", emissive: "#ffffff", emissiveMap: tex.hmiLine, emissiveIntensity: 1.1 }),
    hmiEngrave: std({ color: "#000", emissive: "#ffffff", emissiveMap: tex.hmiEngrave, emissiveIntensity: 1.1 }),
    review: std({ color: "#000", emissive: "#ffffff", emissiveMap: review.texture, emissiveIntensity: 1.15 }),
    ink: [C.yellow, C.pink, C.blue, "#1d1d1f"].map(c => std({ color: c, roughness: 0.15, metalness: 0.1 })),
    // film and paper
    clearFilm: new THREE.MeshPhysicalMaterial({ color: "#e9eef2", roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
    foil: std({ color: "#c7ccd1", metalness: 0.95, roughness: 0.22, side: THREE.DoubleSide }),
    web: tex.web.map(t => std({ map: t, roughness: 0.35, side: THREE.DoubleSide })),
    laminate: new THREE.MeshPhysicalMaterial({ map: tex.web[3], roughness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide }),
    rollSide: new THREE.MeshPhysicalMaterial({ map: rollSide, roughness: 0.3, clearcoat: 0.5 }),
    rollFoilSide: std({ color: "#c3c8cd", metalness: 0.9, roughness: 0.2 }),
    rollClearSide: std({ color: "#d7dde2", metalness: 0.3, roughness: 0.18 }),
    rollEnd: std({ map: tex.rollPrinted, roughness: 0.4, metalness: 0.2 }),
    rollFoilEnd: std({ map: tex.rollFoil, roughness: 0.3, metalness: 0.6 }),
    core: std({ color: "#8a6440", roughness: 0.85 }),
    proof: std({ map: tex.proof, roughness: 0.92 }),
    mark: new THREE.MeshBasicMaterial({ map: tex.mark, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: true }),
    pouchFront: new THREE.MeshPhysicalMaterial({ map: tex.flat, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.25 }),
    pouchBack: new THREE.MeshPhysicalMaterial({ color: C.pink, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.25 }),
    pouchEdge: new THREE.MeshPhysicalMaterial({ color: "#e9dc3b", roughness: 0.45 }),
    pouch: [] as THREE.Material[],
    flat: [] as THREE.Material[],
    bundle: [] as THREE.Material[],
    // packing
    cartonSide: std({ map: tex.cartonSide, roughness: 0.9 }),
    cartonTop: std({ map: tex.cartonTop, roughness: 0.85 }),
    kraft: std({ color: "#b8895a", roughness: 0.92, map: grime }),
    kraftIn: std({ color: "#a57a4e", roughness: 0.95, side: THREE.DoubleSide }),
    carton: [] as THREE.Material[],
    tape: std({ color: C.pink, roughness: 0.3 }),
    band: std({ color: "#f2f0ea", roughness: 0.5 }),
    wood: std({ color: "#b08a5c", roughness: 0.9, map: grime }),
    wrap: new THREE.MeshPhysicalMaterial({ color: "#f4f8fb", roughness: 0.08, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false, clearcoat: 1 }),
    // office
    desk: std({ color: "#e4e0d8", roughness: 0.55 }),
    booth: std({ color: "#000", emissive: "#f3f6ff", emissiveIntensity: 1.6 }),
    boothGrey: std({ color: "#8c8f92", roughness: 0.9 }),
    panel: std({ color: "#e6e7e3", roughness: 0.5, metalness: 0.15, map: grime }),
    porthole: std({ color: "#000", emissive: "#ff8a3d", emissiveIntensity: 0 }),
    fabric: cloth("#2b2f36"),
    // vehicles
    truckBox: glossy(C.yellow),
    truckCab: glossy("#f3f4f2"),
    truckPink: glossy(C.pink),
    forklift: glossy("#e4a713"),
    chassis: std({ color: "#18191b", roughness: 0.6, metalness: 0.3 }),
    rim: std({ color: "#9aa0a6", roughness: 0.35, metalness: 0.85 }),
    tyre: std({ color: "#161718", roughness: 0.85 }),
    glass: new THREE.MeshPhysicalMaterial({ color: "#10161c", roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 1.6 }),
    headlight: std({ color: "#e8edf2", emissive: "#fff1d6", emissiveIntensity: 0, roughness: 0.15, metalness: 0.4 }),
    tail: glow("#ff2a1a", 0.6),
    indicator: glow("#ff9a1a", 0.5),
    beacon: glow("#ffae00", 0),
    interior: std({ color: "#e9e7e1", roughness: 0.8, side: THREE.DoubleSide }),
    deck: std({ color: "#7a6a58", roughness: 0.85 }),
    logo: null as THREE.Material | null,
    logoCab: null as THREE.Material | null,
    // people
    skins: ["#8a5a3c", "#a26f4c", "#70462f", "#b58262", "#94603f"].map(skin),
    shirts: ["#2d3a4f", "#3a4656", "#2a3340", "#cfd7de", "#46505e"].map(cloth),
    pants: ["#232a35", "#2c313a", "#1f252e"].map(cloth),
    vestOrange: std({ map: tex.vestO, roughnessMap: tex.vestORough, roughness: 1, metalness: 0.15 }),
    vestLime: std({ map: tex.vestL, roughnessMap: tex.vestORough, roughness: 1, metalness: 0.15 }),
    coat: cloth("#eef0f1"),
    hatWhite: std({ color: "#f1f1ee", roughness: 0.3 }),
    hatYellow: std({ color: "#f0c21a", roughness: 0.3 }),
    capBlue: cloth("#8fb6d9"),
    glove: cloth("#3d4248"),
    boot: std({ color: "#141517", roughness: 0.55 }),
    lens: std({ color: "#0d0f12", roughness: 0.05, metalness: 0.6 }),
    hair: cloth("#151312"),
    // effects
    puff: new THREE.MeshBasicMaterial({ map: tex.puff, color: "#8b8f94", transparent: true, depthWrite: false, opacity: 0 }),
    shaft: new THREE.MeshBasicMaterial({ map: tex.shaft, color: "#fff2df", transparent: true, opacity: 0.075, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }),
    yard: new THREE.MeshBasicMaterial({ map: tex.yard, toneMapped: false, fog: false }),
    daylight: new THREE.MeshBasicMaterial({ color: "#f6f2e8", toneMapped: false, fog: false }),
  };
  // stand-up pouch: printed front, pink back
  const edge = m.pouchEdge;
  m.pouch = [edge, edge, edge, edge, new THREE.MeshPhysicalMaterial({ map: tex.art, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.25 }), m.pouchBack];
  // box face order: +x, -x, +y (top), -y, +z, -z
  m.flat = [edge, edge, m.pouchFront, m.pouchBack, edge, edge];
  m.bundle = [edge, edge, m.pouchFront, m.pouchBack, edge, edge];
  m.carton = [m.cartonSide, m.cartonSide, m.cartonTop, m.kraft, m.cartonSide, m.cartonSide];

  // rounded boxes are what make machinery read as manufactured rather than as blocks; cache one per size
  const rounded = new Map<string, THREE.BufferGeometry>();
  const rbox = (w: number, h: number, d: number, r = 0.02) => {
    const key = `${w}|${h}|${d}|${r}`;
    let g = rounded.get(key);
    if (!g) {
      g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
      rounded.set(key, g);
    }
    return g;
  };

  const geo = {
    pouch: buildPouchGeometry(),
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 40, 1),
    cylLow: new THREE.CylinderGeometry(1, 1, 1, 16, 1),
    cylOpen: new THREE.CylinderGeometry(1, 1, 1, 40, 1, true),
    disc: new THREE.CircleGeometry(1, 40),
    sphere: new THREE.SphereGeometry(1, 24, 16),
    plane: new THREE.PlaneGeometry(1, 1),
  };

  // the official logo files, drawn onto the truck as decals once loaded
  const ready = Promise.all([loadLogo("/brand/logo-pink.png")]).then(([pink]) => {
    if (pink) {
      const decal = (t: THREE.Texture) => new THREE.MeshPhysicalMaterial({
        map: t, transparent: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4,
      });
      m.logo = decal(pink);
      m.logoCab = decal(pink);
    }
  });

  return { tex, m, geo, rbox, review, ready };
}
export type Kit = ReturnType<typeof createKit>;
