import * as THREE from 'three';
import type { VehicleSpec } from '../types/game';

type Point = [number, number, number];
type Section = [height: number, halfWidth: number, rear: number, front: number, corner: number];

// Bake the fixed parts into one vertex-coloured mesh. Wheels and lights animate separately.
class Panels {
  private vertices: number[] = [];
  private colors: number[] = [];

  triangle(color: number, a: Point, b: Point, c: Point) {
    const tint = new THREE.Color(color);
    this.vertices.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colors.push(tint.r, tint.g, tint.b);
  }

  quad(color: number, a: Point, b: Point, c: Point, d: Point) {
    this.triangle(color, a, b, c);
    this.triangle(color, a, c, d);
  }

  part(color: number, geometry: THREE.BufferGeometry, x: number, y: number, z: number) {
    const p = geometry.attributes.position;
    const index = geometry.index;
    const at = (i: number): Point => {
      const k = index ? index.getX(i) : i;
      return [p.getX(k) + x, p.getY(k) + y, p.getZ(k) + z];
    };
    for (let i = 0; i < (index?.count ?? p.count); i += 3) this.triangle(color, at(i), at(i + 1), at(i + 2));
    geometry.dispose();
  }

  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.part(color, new THREE.BoxGeometry(w, h, d), x, y, z);
  }

  mesh(material: THREE.Material) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

const matte = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
const rubber = 0x202329, ivory = 0xffefc9;
function section([y, w, back, front, r]: Section): Point[] {
  return [[r-w,y,back],[w-r,y,back],[w,y,back+r],[w,y,front-r],
    [w-r,y,front],[r-w,y,front],[-w,y,front-r],[-w,y,back+r]];
}

function mix(a: Point, b: Point, t: number): Point {
  return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
}

export function wheelMesh(radius: number, width: number, accent: number) {
  const parts = new Panels();
  const disc = (color: number, r: number, w: number) =>
    parts.part(color, new THREE.CylinderGeometry(r, r, w, 20).rotateZ(Math.PI/2), 0, 0, 0);
  disc(rubber, radius, width);
  disc(0xe7dfc9, radius * 0.68, width + 0.012);
  disc(0x41454a, radius * 0.54, width + 0.018);
  for (let i = 0; i < 4; i++) {
    parts.part(ivory, new THREE.BoxGeometry(width + 0.024, radius * 1.14, radius * 0.135)
      .rotateX(i * Math.PI / 4), 0, 0, 0);
  }
  disc(accent, radius * 0.19, width + 0.035);
  return parts.mesh(matte());
}

// Profiles are measured from the axle midpoint, +Z facing forward.
const profiles = {
  coupe:          { w: .94, l: 2.14, sill: .25, belt: .97, roof: 1.43, glass: [-1.72, 1.13], top: [-.87, .46] },
  shooting_brake: { w: 1, l: 2.35, sill: .22, belt: .94, roof: 1.36, glass: [-2.14, 1.28], top: [-1.59, .43] },
  van:            { w: .91, l: 2.09, sill: .29, belt: 1.07, roof: 1.87, glass: [-2.035, 1.96], top: [-1.96, 1.53] },
  offroad:        { w: .99, l: 1.99, sill: .4, belt: 1.24, roof: 1.89, glass: [-1.94, 1.09], top: [-1.82, .72] },
};

export function buildShell(spec: VehicleSpec, chassis: THREE.Group, lamps: THREE.Material, brakes: THREE.Material) {
  const { bodyStyle: style, primaryColor: paint, secondaryColor: trim, accentColor: accent } = spec;
  const van = style === 'van', utility = style === 'offroad', ev = style === 'shooting_brake';
  const { w, l, sill, belt, roof, glass, top } = profiles[style];
  const parts = new Panels(), front = new Panels(), rear = new Panels();
  const axle = spec.wheelbase / 2, radius = utility ? .46 : .36;
  const shoulder = radius * 2 + .115;
  const well = radius + .055;
  // Cut wheel wells into the side profile. The inner floor sits between the tyres.
  const outline = new THREE.Shape();
  outline.moveTo(-l, sill);
  for (const z of [-axle, axle]) {
    outline.lineTo(z - well, sill);
    outline.absarc(z, radius, well, Math.PI, 0, true);
    outline.lineTo(z + well, sill);
  }
  outline.lineTo(l, sill);
  outline.lineTo(l, shoulder);
  outline.lineTo(-l, shoulder);
  outline.closePath();
  parts.part(paint, new THREE.ExtrudeGeometry(outline, { depth: w * 2, bevelEnabled: false, curveSegments: 6 })
    .rotateY(-Math.PI / 2), w, 0, 0);
  parts.box(rubber, 0, sill + .135, 0, 1.15, .26, l * 2 - .21);

  const band = (lower: Section, upper: Section, color: number, windows = false) => {
    const low = section(lower), high = section(upper);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const a = low[i], b = low[j], c = high[j], d = high[i];
      if (i % 2 && lower[4] === 0) { parts.triangle(color, a, d, c); continue; }
      if (!windows || i % 2) { parts.quad(color, a, d, c, b); continue; }
      const side = i === 2 || i === 6;
      const panes = side ? (van || utility ? 3 : 2) : 1;
      const point = (u: number, v: number) => mix(mix(a,b,u), mix(d,c,u), v);
      const panel = (tint: number, u: number, v: number, end: number, height: number) =>
        parts.quad(tint, point(u,v), point(u,height), point(end,height), point(end,v));
      panel(trim, 0, 0, 1, .07);
      panel(trim, 0, .93, 1, 1);
      for (let k = 0; k < panes; k++) {
        const start = k / panes, end = (k+1) / panes;
        const inset = side ? .018 : .032;
        panel(color, start, .07, start + inset, .93);
        panel(color, end - inset, .07, end, .93);
        panel(0x233844, start + inset, .07, end - inset, .69);
        panel(0x385563, start + inset, .69, end - inset, .93);
      }
    }
  };
  const waist: Section = [belt, w-.085, -l+.04, l-.09, .12];
  const roofLine: Section = [roof-.055, w-(van || utility ? .12 : .24), top[0], top[1], .09];
  const cap: Section = [roof, roofLine[1]-.055, top[0]+.045, top[1]-.045, .075];
  band([shoulder,w,-l,l,0], waist, paint);
  band([belt,w-.095,glass[0],glass[1],.105], roofLine, paint, true);
  band(roofLine, cap, utility ? trim : paint);
  for (const row of [waist, cap]) {
    const ring = section(row);
    const center: Point = [0,row[0],(row[2]+row[3])/2];
    for (let i = 0; i < 8; i++) parts.triangle(row === cap && utility ? trim : paint, center, ring[(i+1)%8], ring[i]);
  }
  const lightY = shoulder - .125;
  const rearZ = -l-.038, frontZ = l+.038;
  for (const sign of [-1, 1]) {
    // Faceted wheel arch lips, with a dark inner edge and a raised outer flange.
    for (const z of [-axle, axle]) {
      const lip = new THREE.RingGeometry(well, well + .054, 12, 1, 0, Math.PI);
      lip.rotateY(sign * Math.PI/2);
      parts.part(utility ? trim : paint, lip, sign*(w+.047), radius, z);
      const cover = new THREE.CylinderGeometry(well+.054, well+.054, .054, 12, 1, true, 0, Math.PI);
      cover.rotateZ(Math.PI/2);
      parts.part(utility ? trim : paint, cover, sign*(w+.02), radius, z);
    }
    parts.box(trim, 0, sill+.09, sign*l, w*2+.036, .185, .13);
    parts.box(trim, sign*w, sill+.075, 0, .045, .15, 2*(axle-well));
    for (const end of [-1,1]) {
      const overhang = l-axle-well;
      parts.box(trim, sign*w, sill+.075, end*(l-overhang/2), .038, .15, overhang);
    }
    parts.box(accent, sign*(w+.006), shoulder-.18, 0, .018, van ? .135 : .049, 2*(axle-well));
    parts.box(trim, sign*(w+.008), shoulder-.05, -.19, .023, .032, .19);
    // Mirrors attach to the belt, including on the narrow greenhouse of the coupe.
    const mirrorZ = glass[1]-.29;
    parts.box(trim, sign*(w-.128), belt+.035, mirrorZ, .052, .084, .064);
    parts.box(trim, sign*(w-.025), belt+.065, mirrorZ, .18, .038, .06);
    parts.box(paint, sign*(w+.065), belt+.11, mirrorZ, .135, .097, .14);
    parts.box(0x516776, sign*(w+.065), belt+.11, mirrorZ-.071, .111, .073, .012);
    // Split amber indicators and paired brake lamps.
    const x = sign*(w-.266);
    parts.box(trim, x, lightY, rearZ+.02, .51, .187, .06);
    parts.box(0xffac42, x+sign*.185, lightY, rearZ-.018, .088, .123, .023);
    for (const dx of [-.117,.052]) rear.box(0xffffff, x+sign*dx, lightY, rearZ-.02, .156, ev ? .068 : .123, .022);
    if (utility || van) {
      front.part(0xffffff, new THREE.CylinderGeometry(.108,.108,.055,12).rotateX(Math.PI/2), x, lightY, frontZ);
    } else front.box(0xffffff, x, lightY, frontZ, .387, ev ? .06 : .124, .06);
    if (!ev) {
      parts.part(0x889299, new THREE.CylinderGeometry(.065,.065,.125,10).rotateX(Math.PI/2), sign*.45, sill+.055, rearZ);
      parts.part(rubber, new THREE.CylinderGeometry(.047,.047,.13,10).rotateX(Math.PI/2), sign*.45, sill+.055, rearZ-.004);
    }
  }
  parts.box(trim, 0, lightY, l+.008, w*2-.08, .205, .041);
  parts.box(accent, 0, lightY, l+.033, .105, .082, .015);
  parts.box(trim, 0, lightY, rearZ+.019, .93, .182, .047);
  parts.box(ivory, 0, lightY, rearZ-.012, .43, .125, .028);
  for (let i = 0; i < 6; i++) parts.box(0x354052, (i-2.5)*.053, lightY, rearZ-.028, .031, .065, .01);

  // Twin bonnet vents, red chin spoiler and a small offset roof stripe.
  if (style === 'coupe') {
    for (const x of [-.47,.47]) {
      for (let i = 0; i < 3; i++) parts.box(trim,x,belt+.004,1.36+i*.083,.304,.011,.041);
    }
    parts.box(accent, 0, sill+.013, l+.029, 1.82, .044, .116);
    parts.box(accent, .38, roof+.003, (cap[2]+cap[3])/2, .09, .008, cap[3]-cap[2]);
    parts.box(trim, .47, roof+.003, (cap[2]+cap[3])/2, .04, .008, cap[3]-cap[2]);
    for (const x of [-.57,.57]) parts.box(trim, x, belt+.051, -1.9, .068, .132, .152);
    parts.box(trim, 0, belt+.14, -1.92, 1.79, .056, .245);
    for (const x of [-.84,.84]) parts.box(trim, x, belt+.153, -1.92, .038, .106, .27);
  } else if (ev) {
    rear.box(0xffffff, 0, shoulder+.028, -l+.003, 1.61, .039, .033);
    parts.box(trim, 0, roof, top[0], 1.46, .048, .32);
    parts.box(trim, 0, roof+.041, .18, .37, .09, .21);
  } else if (van) {
    for (const x of [-.64,.64]) parts.box(trim, x, roof+.053, -.23, .055, .106, 2.66);
    for (const z of [-1.48,-.66,.16,.98]) parts.box(trim, 0, roof+.11, z, 1.41, .052, .065);
    parts.box(accent, -.265, roof+.272, -.59, .572, .298, 1.51);
    for (const z of [-1.04,-.14]) parts.box(trim, -.265, roof+.274, z, .58, .305, .064);
  } else {
    for (const x of [-.5,-.25,0,.25,.5]) {
      parts.box(trim, x, roof+.074, .51, .23, .152, .169);
      front.box(0xffce72, x, roof+.074, .6, .155, .091, .026);
    }
    for (const [r,depth,color] of [[.417,.245,rubber],[.26,.259,ivory],[.14,.278,trim]]) {
      parts.part(color, new THREE.CylinderGeometry(r,r,depth,20).rotateX(Math.PI/2), 0, 1.036, -l-.12);
    }
  }
  chassis.add(parts.mesh(matte()), front.mesh(lamps), rear.mesh(brakes));
  return { frontZ, rearZ, lightY };
}
