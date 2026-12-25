import type { RoadDefinition, RoadKind } from '../types/game';

/** 路面网格相对道路节点的统一抬升；物理采样也使用同一数值。 */
export const ROAD_SURFACE_LIFT = 0.03;
/** 路肩外缘到地形切槽之间的物理缓坡裙带宽度（视觉上对应草皮/土质护坡）。 */
export const ROAD_APRON_WIDTH = 2.4;
/** 地形在道路走廊内被压到路面以下多少，保证三角面不会顶穿路面。 */
export const ROAD_BED_DROP = 0.62;
/** 道路走廊在路肩之外继续压平的安全宽度。 */
export const ROAD_FLAT_EXTRA = 8.0;
/** 压平区之后回接自然地形的过渡宽度。 */
export const ROAD_BLEND_WIDTH = 10.0;

export type ShoulderMaterial = 'sidewalk' | 'gravel' | 'concrete';
export type CenterLineStyle = 'dashed' | 'solid' | 'double' | 'none';

export interface RoadStyle {
  kind: RoadKind;
  shoulderWidth: number;
  shoulderMaterial: ShoulderMaterial;
  shoulderDrop: number;
  /** 同一节点上不同道路叠放时的微小抬升，避免共面闪烁。 */
  renderOffset: number;
  lanesPerDirection: number;
  medianWidth: number;
  hasEdgeLines: boolean;
  centerStyle: CenterLineStyle;
  /** 是否在路肩外侧布置护栏/轮廓标。 */
  guardrail: boolean;
  bollardSpacing: number;
}

const STYLES: Record<RoadKind, Omit<RoadStyle, 'kind'>> = {
  street: {
    shoulderWidth: 1.6,
    shoulderMaterial: 'sidewalk',
    shoulderDrop: 0.035,
    renderOffset: 0.006,
    lanesPerDirection: 1,
    medianWidth: 0,
    hasEdgeLines: false,
    centerStyle: 'dashed',
    guardrail: false,
    bollardSpacing: 0,
  },
  highway: {
    shoulderWidth: 1.3,
    shoulderMaterial: 'gravel',
    shoulderDrop: 0.06,
    renderOffset: 0.02,
    lanesPerDirection: 2,
    medianWidth: 1.2,
    hasEdgeLines: true,
    centerStyle: 'double',
    guardrail: true,
    bollardSpacing: 0,
  },
  mountain: {
    shoulderWidth: 1.2,
    shoulderMaterial: 'gravel',
    shoulderDrop: 0.055,
    renderOffset: 0.012,
    lanesPerDirection: 1,
    medianWidth: 0,
    hasEdgeLines: true,
    centerStyle: 'solid',
    guardrail: false,
    bollardSpacing: 12,
  },
  rural: {
    shoulderWidth: 1.4,
    shoulderMaterial: 'gravel',
    shoulderDrop: 0.07,
    renderOffset: 0.002,
    lanesPerDirection: 1,
    medianWidth: 0,
    hasEdgeLines: false,
    centerStyle: 'none',
    guardrail: false,
    bollardSpacing: 24,
  },
  bridge: {
    shoulderWidth: 0.7,
    shoulderMaterial: 'concrete',
    shoulderDrop: 0.025,
    renderOffset: 0.024,
    lanesPerDirection: 1,
    medianWidth: 0,
    hasEdgeLines: true,
    centerStyle: 'solid',
    guardrail: false,
    bollardSpacing: 0,
  },
  tunnel: {
    shoulderWidth: 0.8,
    shoulderMaterial: 'concrete',
    shoulderDrop: 0.025,
    renderOffset: 0.03,
    lanesPerDirection: 1,
    medianWidth: 0,
    hasEdgeLines: true,
    centerStyle: 'solid',
    guardrail: false,
    bollardSpacing: 0,
  },
};

export function getRoadKind(road: RoadDefinition): RoadKind {
  if (road.isTunnel) return 'tunnel';
  if (road.isBridge) return 'bridge';
  if (road.kind) return road.kind;
  return road.surface === 'dirt' ? 'rural' : 'street';
}

export function getRoadStyle(road: RoadDefinition): RoadStyle {
  const kind = getRoadKind(road);
  return { kind, ...STYLES[kind] };
}

/** 路面 + 路肩的物理/视觉总半宽。 */
export function getRoadShoulderHalfWidth(road: RoadDefinition): number {
  return road.width * 0.5 + getRoadStyle(road).shoulderWidth;
}

/** 路面视觉抬升（含同类错层）。 */
export function getRoadTopOffset(road: RoadDefinition): number {
  return ROAD_SURFACE_LIFT + getRoadStyle(road).renderOffset;
}

/** 绿植必须避开的道路半宽（含路肩和一点余量）。 */
export function getRoadClearHalfWidth(road: RoadDefinition): number {
  return getRoadShoulderHalfWidth(road) + 0.8;
}
