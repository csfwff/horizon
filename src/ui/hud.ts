import { LANDMARKS, PR_STUNTS, WEST_TUNNEL } from '../data/worldConfig';
import { ACHIEVEMENTS, ACHIEVEMENT_CATEGORIES } from '../data/achievements';
import { RACE_EVENTS } from '../data/events';
import { SEASONS, VEHICLES } from '../data/vehicles';
import { drawFullMap, drawMinimap } from './worldMap';
import type {
  AchievementDef,
  GameMode,
  GameProgress,
  PhotoFilter,
  RaceEventDef,
  RaceEventId,
  SeasonId,
  TelemetryState,
} from '../types/game';

export interface HudCallbacks {
  onStartGame: () => void;
  onOpenMenu: () => void;
  onResume: () => void;
  onReturnToTitle: () => void;
  onSeasonChange: (season: SeasonId) => void;
  onVehicleChange: (vehicleId: string) => void;
  onTeleport: (x: number, z: number, heading?: number) => void;
  onStartRace: (eventId: RaceEventId) => void;
  onAbortRace: () => void;
  onTogglePhoto: () => void;
  onPhotoFilterChange: (filter: PhotoFilter) => void;
  onTakeSnapshot: () => void;
  onToggleRadio: (enabled: boolean) => void;
  onToggleMute: (muted: boolean) => void;
  onToggleReducedMotion: (reduced: boolean) => void;
  onResetCar: () => void;
  onMapToggle: () => void;
  onTouchInput: (
    key: 'throttle' | 'brake' | 'left' | 'right' | 'handbrake',
    pressed: boolean,
  ) => void;
}

export type MenuTab = 'journey' | 'events' | 'achievements' | 'settings' | 'controls';
export type MenuView = 'home' | 'planner';

const PHOTO_FILTERS: { id: PhotoFilter; label: string; hint: string }[] = [
  { id: 'none', label: '原色', hint: '青川本色' },
  { id: 'celadon', label: '青瓷', hint: '雨过天青' },
  { id: 'autumn_gold', label: '金秋', hint: '赤金暖照' },
  { id: 'ink_wash', label: '水墨', hint: '墨分五色' },
  { id: 'neon_night', label: '霓虹', hint: '千宫灯火' },
];

const TELEPORTS: { label: string; note: string; value: string }[] = [
  { label: '赤龙飞渡', note: '红桥南岸 · 江声入耳', value: '-20,95,3.14159' },
  { label: '1932 铁笛旧驿', note: '直线驿道 · 老月台', value: '-140,-130,1.5708' },
  { label: '岚山盘道', note: '半山云杉 · 连续发卡弯', value: '6.5,-799.0,-3.115' },
  { label: '卧舟水洞', note: '南口洞天 · 湖山在望', value: '-204,-940,3.14159' },
  { label: '瑶镜天湖', note: '南岸雪堤 · 冬季冰面', value: '-173,-925,3.14159' },
  { label: '梦华千宫', note: '万象风华台前', value: '675,690,0' },
  { label: '青鸾桥', note: '霁江新虹 · 青鸾街口', value: '-75,112,3.14159' },
  { label: '霁州旧城', note: '凌云塔 · 醉月阁', value: '106,-54,3.14159' },
  { label: '栖鹭湖', note: '环湖路 · 白鹭浅滩', value: '-128,576,1.5708' },
  { label: '霁川体育中心', note: '栖鹭湖南岸 · 环形看台', value: '-20,583,0' },
  { label: '栖霞隧道', note: '快速环路 · 穿山而行', value: `${WEST_TUNNEL.x},${WEST_TUNNEL.start + 12},0` },
  { label: 'S12 霁川绕城高速', note: '北环高速 · 城市快速通道', value: '433.76,-545.75,0.8' },
  { label: '锦帆云肆', note: '东郊商贸矩阵', value: '760,256,1.5708' },
  { label: '太极棋坪村', note: '八卦水乡 · 花海梯田', value: '-800,-500,0' },
  { label: '赤壁丹崖', note: '红岩绝壁 · 玄石烟村', value: '-800,880,0' },
  { label: '云岫湖', note: '南屏山间 · 环库公路', value: '-360,785,0' },
  { label: '云帆广场', note: '商业地标 · 玻璃中庭', value: '199,76,3.14159' },
  { label: '青溪田畴', note: '城南田垄 · 四时新绿', value: '90,439,0' },
];

const ZONE_DEFAULT: Record<string, { name: string; sub: string }> = {
  tunnel: { name: '卧舟水洞', sub: '穿山溶洞 · 幽蓝暗河' },
  water: { name: '三江汇流', sub: '涉水浅滩 · 江风扑面' },
  bridge: { name: '霁溪虹桥', sub: '飞架三江 · 水光入镜' },
};

function formatTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatTargetTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(Math.floor(safe % 60)).padStart(2, '0')}`;
}

function formatStars(stars: number): string {
  const filled = Math.max(0, Math.min(3, Math.round(stars)));
  return `${'★'.repeat(filled)}${'☆'.repeat(3 - filled)}`;
}

const STUNT_KINDS: Record<string, { seal: string; label: string }> = {
  speed_trap: { seal: '速', label: '测速门' },
  danger_sign: { seal: '跃', label: '飞跃台' },
  drift_zone: { seal: '滑', label: '漂移段' },
};

function formatStuntValue(unit: string, value: number): string {
  return `${Math.round(value).toLocaleString('zh-CN')} ${unit}`;
}

function raceCardsHtml(): string {
  return RACE_EVENTS.map(
    (event, index) => `
      <button class="race-card" data-race="${event.id}" type="button">
        <span class="race-index">${String(index + 1).padStart(2, '0')}</span>
        <span class="race-copy">
          <span class="race-head">
            <b class="race-name">${event.name}</b>
            <em class="race-kicker">${event.kicker} · ${event.checkpoints.length} 检查点</em>
          </span>
          <small class="race-desc">${event.description}</small>
          <span class="race-targets">一星 ${formatTargetTime(event.starTimes[0])} · 二星 ${formatTargetTime(event.starTimes[1])} · 三星 ${formatTargetTime(event.starTimes[2])}</span>
          <span class="race-meta">
            <span class="race-best">尚无战绩</span>
            <span class="race-stars">☆☆☆</span>
            <span class="race-go">发车 →</span>
          </span>
        </span>
      </button>`,
  ).join('');
}

function stuntCellsHtml(): string {
  return PR_STUNTS.map((stunt) => {
    const kind = STUNT_KINDS[stunt.type] ?? { seal: '技', label: '特技' };
    return `
      <div class="stunt-cell" data-stunt="${stunt.id}">
        <span class="stunt-head">
          <span class="stunt-seal">${kind.seal}</span>
          <b>${stunt.name}</b>
          <span class="stunt-stars">☆☆☆</span>
        </span>
        <small class="stunt-record">${kind.label} · 一星线 ${formatStuntValue(stunt.unit, stunt.starThresholds[0])}</small>
      </div>`;
  }).join('');
}

function achievementGroupsHtml(): string {
  return ACHIEVEMENT_CATEGORIES.map((category) => {
    const items = ACHIEVEMENTS.filter((achievement) => achievement.category === category.id);
    return `
      <section class="ach-group" data-ach-group="${category.id}">
        <div class="ach-group-head">
          <h3>${category.label}</h3>
          <small data-ach-group-count="${category.id}">0 / ${items.length}</small>
        </div>
        <div class="ach-rows">
          ${items
            .map(
              (achievement) => `
                <article class="ach-row" data-achievement="${achievement.id}">
                  <span class="ach-seal">${achievement.seal}</span>
                  <span class="ach-copy">
                    <b>${achievement.title}</b>
                    <small>${achievement.description}</small>
                  </span>
                  <span class="ach-state">未立</span>
                </article>`,
            )
            .join('')}
        </div>
      </section>`;
  }).join('');
}

function seasonCardsHtml(): string {
  return (Object.keys(SEASONS) as SeasonId[])
    .map((id) => {
      const cfg = SEASONS[id];
      const glyph = cfg.name.charAt(0);
      return `
        <button class="season-card" data-season="${id}" type="button">
          <span class="season-glyph">${glyph}</span>
          <span class="season-copy">
            <span class="season-card-name">${cfg.name.slice(4)}</span>
            <small>${cfg.poem}</small>
          </span>
        </button>`;
    })
    .join('');
}

function carCardsHtml(): string {
  return VEHICLES.map(
    (v) => `
      <button class="car-card" data-vehicle="${v.id}" type="button">
        <span class="car-card-top"><b>${v.brand}</b><span>${v.piClass} · ${v.piScore}</span></span>
        <img class="car-preview" src="${import.meta.env.BASE_URL}cars/${v.id}.webp" width="560" height="320" alt="" draggable="false">
        <span class="car-card-model">${v.model}</span>
        <small>${v.drivetrain}${v.isElectric ? ' · 纯电' : ''} · ${v.tagline.split(' · ')[0]}</small>
      </button>`,
  ).join('');
}

function teleportHtml(): string {
  return TELEPORTS.map(
    (t, i) => `
      <button class="teleport-card" data-tp="${t.value}" type="button">
        <span class="teleport-index">${String(i + 1).padStart(2, '0')}</span>
        <span class="teleport-copy"><b>${t.label}</b><small>${t.note}</small></span>
      </button>`,
  ).join('');
}

function photoFilterHtml(): string {
  return PHOTO_FILTERS.map(
    (f) => `<button class="filter-pill${f.id === 'none' ? ' active' : ''}" data-filter="${f.id}" type="button">${f.label}</button>`,
  ).join('');
}

export class HudManager {
  private root: HTMLElement;
  private cb: HudCallbacks;

  private titleScreen!: HTMLElement;
  private driveLayer!: HTMLElement;
  private pauseScreen!: HTMLElement;
  private pausePanel!: HTMLElement;
  private pauseHomeEl!: HTMLElement;
  private pausePlannerEl!: HTMLElement;
  private photoUi!: HTMLElement;
  private pauseClose!: HTMLButtonElement;
  private pauseButton!: HTMLButtonElement;
  private btnOpenPlanner!: HTMLButtonElement;
  private btnOpenEvents!: HTMLButtonElement;
  private btnOpenSettings!: HTMLButtonElement;
  private btnBackHome!: HTMLButtonElement;
  private touchPad!: HTMLElement;
  private zoneBadgeEl!: HTMLElement;
  private modeHintEl!: HTMLElement;
  private speedHudEl!: HTMLElement;
  private minimapButton!: HTMLButtonElement;
  private minimapCanvas!: HTMLCanvasElement;
  private mapScreenEl!: HTMLElement;
  private mapCanvas!: HTMLCanvasElement;
  private mapLocationEl!: HTMLElement;
  private mapCloseButton!: HTMLButtonElement;
  private mapScrimEl!: HTMLElement;
  private mapOpen = false;
  private lastMapDraw = 0;

  private titlePoemEl!: HTMLElement;
  private titleSeasonLineEl!: HTMLElement;
  private zoneNameEl!: HTMLElement;
  private zoneSubEl!: HTMLElement;
  private zoneMarkEl!: HTMLElement;
  private speedNumEl!: HTMLElement;
  private speedArcEl!: SVGPathElement;
  private gearBadgeEl!: HTMLElement;
  private boostFillEl!: HTMLElement;
  private surfaceLabelEl!: HTMLElement;
  private skillPillEl!: HTMLElement;
  private skillTextEl!: HTMLElement;
  private skillComboEl!: HTMLElement;
  private tripLogEl!: HTMLElement;
  private seasonCaptionEl!: HTMLElement;
  private seasonCaptionNameEl!: HTMLElement;
  private seasonCaptionPoemEl!: HTMLElement;
  private raceHudEl!: HTMLElement;
  private raceHudTitleEl!: HTMLElement;
  private raceHudRouteEl!: HTMLElement;
  private raceTimeEl!: HTMLElement;
  private raceCpEl!: HTMLElement;
  private raceRivalEl!: HTMLElement;
  private countdownEl!: HTMLElement;
  private raceEvent: RaceEventDef | null = null;
  private abortRaceButton!: HTMLButtonElement;
  private raceCards: HTMLButtonElement[] = [];
  private stuntCells: HTMLElement[] = [];

  private pauseSeasonEl!: HTMLElement;
  private pauseCarEl!: HTMLElement;
  private pauseFameEl!: HTMLElement;
  private pauseCreditsEl!: HTMLElement;
  private seasonCards: HTMLButtonElement[] = [];
  private carCards: HTMLButtonElement[] = [];
  private tabButtons: HTMLButtonElement[] = [];
  private tabPanels: HTMLElement[] = [];

  private radioSwitch!: HTMLButtonElement;
  private muteSwitch!: HTMLButtonElement;
  private motionSwitch!: HTMLButtonElement;
  private photoNoticeEl!: HTMLElement;

  private achievementRows: HTMLElement[] = [];
  private achievementCountEl!: HTMLElement;
  private achievementMeterEl!: HTMLElement;
  private achievementGroupCountEls: HTMLElement[] = [];
  private achievementToastEl!: HTMLElement;
  private achievementToastSealEl!: HTMLElement;
  private achievementToastSmallEl!: HTMLElement;
  private achievementToastTitleEl!: HTMLElement;
  private achievementToastDetailEl!: HTMLElement;
  private achievementQueue: AchievementDef[] = [];
  private achievementToastTimer: number | null = null;
  private achievementToastActive = false;

  private photoNoticeTimer: number | null = null;
  private seasonCaptionTimer: number | null = null;
  private zoneBadgeTimer: number | null = null;
  private modeHintTimer: number | null = null;
  private lastSpeed = -1;
  private zoneKey = '';
  private lastFame = '';
  private lastCredits = '';
  private lastMode: GameMode = 'title';
  private hudHidden = false;
  private radioEnabled = true;
  private muted = false;
  private reducedMotion = false;
  private currentTab: MenuTab = 'journey';
  private menuView: MenuView = 'home';
  private modeHintShown = false;
  private planSections: HTMLDetailsElement[] = [];

  constructor(root: HTMLElement, cb: HudCallbacks) {
    this.root = root;
    this.cb = cb;
    this.renderBaseMarkup();
    this.cacheElements();
    this.bindEvents();
    this.syncSwitches();
    this.setMode('title');
  }

  private renderBaseMarkup(): void {
    this.root.innerHTML = `
      <section class="title-screen" id="title-screen" aria-label="双星渡 青川行记">
        <div class="title-scrim"></div>
        <div class="title-content">
          <div class="title-kicker"><span></span>三面环山 · 三江汇流<span></span></div>
          <h1 class="title-main">双星渡</h1>
          <div class="title-sub">青川行记</div>
          <p class="title-poem" id="title-poem">烟雨润青石，金波满棋坪</p>
          <div class="title-season-line" id="title-season-line">春 · 清明烟雨</div>
          <button class="start-cta" id="btn-start-game" type="button">
            <span>鸣笛出发</span>
            <span class="start-cta-arrow" aria-hidden="true">→</span>
          </button>
          <p class="title-hint">
            <span class="hint-desktop">点击或按 Enter 出发 · 行旅中 Esc 可暂歇</span>
            <span class="hint-touch">点击画面出发 · 行旅中可随时暂歇</span>
          </p>
        </div>
        <div class="title-credit"><span class="credit-seal">霁溪</span><span>四时行旅 · 山河为卷</span></div>
      </section>

      <div class="drive-layer" id="drive-layer">
        <div class="zone-badge" id="zone-badge">
          <span class="zone-mark" id="zone-mark">域</span>
          <div class="zone-copy">
            <span class="zone-label">所在域</span>
            <span class="zone-name" id="zone-name">霁溪府</span>
            <small id="zone-sub">青石绣巷古楼群</small>
          </div>
        </div>

        <button class="minimap-button" id="btn-minimap" type="button" aria-label="打开青川舆图（Tab）">
          <canvas id="minimap-canvas" width="480" height="480" aria-hidden="true"></canvas>
          <span class="minimap-north" aria-hidden="true">北</span>
          <span class="minimap-caption"><b>舆图</b><kbd>Tab</kbd></span>
        </button>

        <div class="skill-pill" id="skill-pill">
          <span id="skill-text">御风连携</span>
          <b id="skill-combo">×1.0</b>
        </div>

        <button class="pause-button" id="btn-pause" type="button" aria-label="暂歇与设置">
          <span></span><span></span>
        </button>

        <div class="mode-hint" id="mode-hint">
          <span class="hint-key">H</span><span>隐藏界面</span><i></i><span class="hint-key">Tab</span><span>山河舆图</span><i></i><span class="hint-key">Esc</span><span>行旅暂歇</span>
        </div>

        <div class="trip-log" id="trip-log" aria-live="polite"></div>

        <div class="season-caption" id="season-caption" aria-live="polite">
          <span class="season-caption-kicker">时令流转</span>
          <span class="season-caption-name" id="season-caption-name"></span>
          <span class="season-caption-poem" id="season-caption-poem"></span>
        </div>

        <div class="race-hud" id="race-hud">
          <div class="race-hud-head"><span id="race-hud-title">山河计时</span><small id="race-rival">对手 -- m</small></div>
          <div class="race-time" id="race-time">00:00.0</div>
          <div class="race-hud-foot"><span id="race-cp">检查点 1 / ${RACE_EVENTS[0].checkpoints.length}</span><span id="race-hud-route">${RACE_EVENTS[0].name}</span></div>
        </div>

        <div class="race-countdown" id="race-countdown" aria-live="assertive"></div>

        <div class="hud-speed" id="hud-speed">
          <svg class="speed-dial" viewBox="0 0 220 196" aria-hidden="true">
            <path class="dial-shadow" d="M 42.45 147 A 78 78 0 1 1 177.55 147"></path>
            <path class="dial-ticks" d="M 42.45 147 A 78 78 0 1 1 177.55 147" pathLength="100"></path>
            <path class="dial-track" d="M 42.45 147 A 78 78 0 1 1 177.55 147" pathLength="100"></path>
            <path class="dial-fill" id="speed-arc" d="M 42.45 147 A 78 78 0 1 1 177.55 147" pathLength="100"></path>
          </svg>
          <div class="speed-readout"><span id="speed-num">0</span><small>KM/H</small></div>
          <div class="gear-badge" id="gear-badge" aria-label="档位">1</div>
          <div class="speed-footer">
            <span class="surface-tag" id="surface-label">干爽柏油</span>
            <div class="boost-row"><span>超频</span><div class="boost-track"><span id="boost-fill"></span></div></div>
          </div>
        </div>

        <div class="touch-pad" id="touch-pad" aria-label="触屏驾驶">
          <div class="touch-steer">
            <button type="button" class="touch-btn" data-touch="left" aria-label="左转">‹</button>
            <button type="button" class="touch-btn" data-touch="right" aria-label="右转">›</button>
          </div>
          <div class="touch-pedals">
            <button type="button" class="touch-btn touch-hb" data-touch="handbrake" aria-label="手刹">手刹</button>
            <button type="button" class="touch-btn touch-brake" data-touch="brake" aria-label="刹车">刹</button>
            <button type="button" class="touch-btn touch-gas" data-touch="throttle" aria-label="油门">油</button>
          </div>
        </div>
      </div>

      <div class="pause-screen" id="pause-screen">
        <div class="pause-scrim"></div>
        <section class="pause-panel" role="dialog" aria-modal="true" aria-labelledby="pause-title">
          <header class="pause-head">
            <div class="pause-heading">
              <h2 id="pause-title">行旅暂歇</h2>
            </div>
            <div class="pause-context">
              <div><small>当下</small><span id="pause-season">春 · 清明烟雨</span></div>
              <div><small>座驾</small><span id="pause-car">朝雾社 · 素雪 86</span></div>
              <div><small>行囊</small><span><i id="pause-fame">清望 1,200</i> · <i id="pause-credits">青蚨 50,000</i></span></div>
            </div>
          </header>

          <div class="pause-home-view" id="pause-home-view">
            <div class="pause-home-actions">
              <button class="pause-primary" id="btn-resume" type="button">
                <span>继续行旅</span>
                <span class="pause-primary-meta"><span class="key-note">Esc</span><i aria-hidden="true">→</i></span>
              </button>
              <button class="pause-row" id="btn-open-planner" type="button">
                <span class="pause-row-copy"><b>行旅规划</b><small>时令 · 座驾 · 山河驿站</small></span>
                <span class="pause-row-arrow" aria-hidden="true">→</span>
              </button>
              <button class="pause-row" id="btn-open-events" type="button">
                <span class="pause-row-copy"><b>赛事与功业</b><small>四条计时路线 · 七处特技 · 行旅功业</small></span>
                <span class="pause-row-arrow" aria-hidden="true">→</span>
              </button>
              <button class="pause-row" id="btn-open-settings" type="button">
                <span class="pause-row-copy"><b>设置与操作</b><small>声音 · 镜头 · 按键</small></span>
                <span class="pause-row-arrow" aria-hidden="true">→</span>
              </button>
              <button class="pause-row pause-row-quiet" id="btn-title" type="button">返回标题</button>
            </div>
          </div>

          <div class="pause-planner-view" id="pause-planner-view" hidden>
            <div class="planner-bar">
              <button class="planner-back" id="btn-back-home" type="button">← 暂歇</button>
              <span class="planner-caption">行旅规划</span>
            </div>

          <nav class="menu-tabs" role="tablist" aria-label="行旅规划">
            <button class="menu-tab active" data-tab="journey" type="button" role="tab">旅程</button>
            <button class="menu-tab" data-tab="events" type="button" role="tab">赛事</button>
            <button class="menu-tab" data-tab="achievements" type="button" role="tab">功业</button>
            <button class="menu-tab" data-tab="settings" type="button" role="tab">设置</button>
            <button class="menu-tab" data-tab="controls" type="button" role="tab">操作</button>
          </nav>

          <div class="menu-panels">
            <div class="menu-panel active" data-panel="journey">
              <details class="plan-section" name="planner" open>
                <summary class="plan-summary">
                  <span class="plan-index">01</span>
                  <span class="plan-title">时令</span>
                  <small>换季需要片刻流转</small>
                  <span class="plan-more" aria-hidden="true"></span>
                </summary>
                <div class="plan-body">
                  <div class="season-grid" id="season-grid">${seasonCardsHtml()}</div>
                </div>
              </details>

              <details class="plan-section" name="planner">
                <summary class="plan-summary">
                  <span class="plan-index">02</span>
                  <span class="plan-title">座驾</span>
                  <small>换车不停旅程</small>
                  <span class="plan-more" aria-hidden="true"></span>
                </summary>
                <div class="plan-body">
                  <div class="car-grid" id="car-grid">${carCardsHtml()}</div>
                </div>
              </details>

              <details class="plan-section" name="planner">
                <summary class="plan-summary">
                  <span class="plan-index">03</span>
                  <span class="plan-title">山河驿站</span>
                  <small>去往已识得的地方</small>
                  <span class="plan-more" aria-hidden="true"></span>
                </summary>
                <div class="plan-body">
                  <div class="teleport-grid" id="teleport-grid">${teleportHtml()}</div>
                </div>
              </details>

              <div class="utility-actions">
                <button class="menu-action" id="btn-enter-photo" type="button">山野留影</button>
                <button class="menu-action" id="btn-reset-car" type="button">复位车头</button>
              </div>
            </div>

            <div class="menu-panel" data-panel="events">
              <section class="menu-section">
                <div class="section-label"><span>山河计时</span><small>四车同场 · 计时排位 · 点击发车</small></div>
                <div class="race-list" id="race-list">${raceCardsHtml()}</div>
                <div class="event-actions">
                  <button class="event-abort" id="btn-abort-race" type="button" hidden>中止当前赛事</button>
                  <p class="event-note">按 T 也可发车或中止。完赛按用时评星；只有刷新个人最佳才会额外结算清望与青蚨。发车会重置到该路线起点并开始三秒倒数。</p>
                </div>
              </section>
              <section class="menu-section">
                <div class="section-label"><span>山河特技</span><small>测速 · 飞跃 · 漂移 · 一星入册</small></div>
                <div class="stunt-grid" id="stunt-grid">${stuntCellsHtml()}</div>
                <p class="event-note">七处特技点各自记录最佳成绩；一星以上才记入功业簿，刷新最佳才会再次结算奖励。</p>
              </section>
            </div>

            <div class="menu-panel" data-panel="achievements">
              <section class="ach-summary">
                <div class="section-label"><span>山河功业</span><small id="ach-count">已立 0 / 0</small></div>
                <p class="setting-note">功业会随行旅自动记入本地行囊，刷新或重开浏览器后仍会保留；解锁时赠清望与青蚨，并出现在画面顶端。</p>
                <div class="ach-meter" aria-hidden="true"><span id="ach-meter-fill"></span></div>
              </section>
              <div id="achievement-groups">${achievementGroupsHtml()}</div>
              <p class="setting-note ach-footnote">赛事与最佳成绩会一并保存；想从头开始，可在浏览器站点数据中清除本站本地存储。</p>
            </div>

            <div class="menu-panel" data-panel="settings">
              <section class="menu-section">
                <div class="section-label"><span>声音</span><small>引擎 · 风噪 · 环境 · 电台</small></div>
                <button class="setting-row" id="set-radio" type="button" role="switch" aria-checked="true">
                  <span class="setting-copy"><b>星野电台</b><small>随季节换台；进洞时信号会自动衰减</small></span>
                  <span class="toggle"><span></span></span>
                </button>
                <button class="setting-row" id="set-mute" type="button" role="switch" aria-checked="false">
                  <span class="setting-copy"><b>全静音</b><small>保留游戏画面与提示</small></span>
                  <span class="toggle"><span></span></span>
                </button>
              </section>
              <section class="menu-section">
                <div class="section-label"><span>镜头</span><small>舒适度</small></div>
                <button class="setting-row" id="set-motion" type="button" role="switch" aria-checked="false">
                  <span class="setting-copy"><b>减少镜头晃动</b><small>降低冲击震动、漂移侧倾与标题镜头漂移</small></span>
                  <span class="toggle"><span></span></span>
                </button>
                <p class="setting-note">
                <span class="hint-desktop">默认驾驶界面只保留速度、档位与超频；所在域、行旅纪事与提示只在需要时短暂出现。按 H 可完全隐藏驾驶界面。</span>
                <span class="hint-touch">默认驾驶界面只保留速度、档位与触屏按键；所在域、旅记与提示只在需要时短暂出现。点击右上角暂停按钮即可暂歇。</span>
              </p>
              </section>
            </div>

            <div class="menu-panel" data-panel="controls">
              <section class="menu-section">
                <div class="section-label"><span>驾驶</span><small>键盘 / 触屏</small></div>
                <div class="key-grid">
                  <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>油门 / 转向 / 刹车</span></div>
                  <div><kbd>Space</kbd><span>手刹 · 甩尾</span></div>
                  <div><kbd>Shift</kbd><span>超频 / 电驱推进</span></div>
                  <div><kbd>R</kbd><span>复位车头</span></div>
                </div>
              </section>
              <section class="menu-section">
                <div class="section-label"><span>行旅</span><small>功能快捷键</small></div>
                <div class="key-grid">
                  <div><kbd>Enter</kbd><span>鸣笛出发</span></div>
                  <div><kbd>Esc</kbd><span>行旅暂歇 / 返回</span></div>
                  <div><kbd>T</kbd><span>开启或中止当前赛事</span></div>
                  <div><kbd>V</kbd><span>打开行旅规划 · 换车</span></div>
                  <div><kbd>C</kbd><span>切换视角：跟车 / 远景 / 座舱 / 俯瞰</span></div>
                  <div><kbd>P</kbd><span>山野留影</span></div>
                  <div><kbd>Tab</kbd><span>打开 / 合上青川舆图</span></div>
                  <div><kbd>H</kbd><span>完全隐藏 / 恢复驾驶界面</span></div>
                  <div><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd><kbd>4</kbd><span>春 / 夏 / 秋 / 冬</span></div>
                  <div><kbd>M</kbd><span>电台开关</span></div>
                </div>
              </section>
              <p class="setting-note">触屏设备会自动显示驾驶键；点击右上角暂停按钮即可进入菜单。</p>
            </div>
          </div>
          </div>
        </section>
      </div>

      <section class="map-screen" id="map-screen" role="dialog" aria-modal="true" aria-labelledby="map-title" hidden>
        <div class="map-scrim" id="map-scrim"></div>
        <div class="map-sheet">
          <header class="map-head">
            <div class="map-title-block">
              <small>青川行旅 · 山河总图</small>
              <h2 id="map-title">青川舆图</h2>
            </div>
            <div class="map-head-meta">
              <span class="map-location" id="map-location">霁溪近郊</span>
              <button class="map-close" id="btn-map-close" type="button">合卷 <kbd>Tab</kbd></button>
            </div>
          </header>
          <div class="map-frame">
            <canvas id="world-map-canvas" width="1600" height="1600" aria-label="青川开放世界地形、路网与地标地图"></canvas>
          </div>
          <footer class="map-foot">
            <div class="map-legend">
              <span><i class="map-key map-key-road"></i>道路</span>
              <span><i class="map-key map-key-express"></i>高速 / 快速路</span>
              <span><i class="map-key map-key-tunnel"></i>隧道</span>
              <span><i class="map-key map-key-water"></i>江溪与湖泊</span>
              <span><i class="map-key map-key-player"></i>当前位置</span>
            </div>
            <span class="map-source">参考 OpenStreetMap / Terrarium 地形重建 · 地名为虚构</span>
          </footer>
        </div>
      </section>

      <div class="photo-ui" id="photo-ui">
        <div class="photo-brand"><small>双星渡 · 青川行记</small><span>山野留影</span></div>
        <div class="photo-actions-top">
          <button class="photo-exit" id="btn-exit-photo" type="button">返回驾驶</button>
        </div>
        <div class="photo-controls">
          <span class="photo-tip">拖动环绕 · 滚轮缩放</span>
          <div class="photo-filters" id="photo-filters">${photoFilterHtml()}</div>
          <button class="photo-snapshot" id="btn-snapshot" type="button">留存此景</button>
        </div>
        <div class="photo-notice" id="photo-notice" role="status"></div>
      </div>

      <div class="achievement-toast" id="achievement-toast" role="status" aria-live="polite">
        <span class="ach-toast-seal" id="ach-toast-seal"></span>
        <div class="ach-toast-copy">
          <small id="ach-toast-small">山河功业 · 已立</small>
          <b id="ach-toast-title"></b>
          <span id="ach-toast-detail"></span>
        </div>
      </div>
    `;
  }

  private cacheElements(): void {
    const q = <T extends HTMLElement>(sel: string): T => {
      const el = this.root.querySelector(sel);
      if (!el) throw new Error(`HUD missing ${sel}`);
      return el as T;
    };
    this.titleScreen = q('#title-screen');
    this.driveLayer = q('#drive-layer');
    this.pauseScreen = q('#pause-screen');
    this.pausePanel = q('.pause-panel');
    this.pauseHomeEl = q('#pause-home-view');
    this.pausePlannerEl = q('#pause-planner-view');
    this.photoUi = q('#photo-ui');
    this.pauseClose = q<HTMLButtonElement>('#btn-resume');
    this.pauseButton = q<HTMLButtonElement>('#btn-pause');
    this.btnOpenPlanner = q<HTMLButtonElement>('#btn-open-planner');
    this.btnOpenEvents = q<HTMLButtonElement>('#btn-open-events');
    this.btnOpenSettings = q<HTMLButtonElement>('#btn-open-settings');
    this.btnBackHome = q<HTMLButtonElement>('#btn-back-home');
    this.touchPad = q('#touch-pad');
    this.zoneBadgeEl = q('#zone-badge');
    this.modeHintEl = q('#mode-hint');
    this.speedHudEl = q('#hud-speed');
    this.minimapButton = q<HTMLButtonElement>('#btn-minimap');
    this.minimapCanvas = q<HTMLCanvasElement>('#minimap-canvas');
    this.mapScreenEl = q('#map-screen');
    this.mapCanvas = q<HTMLCanvasElement>('#world-map-canvas');
    this.mapLocationEl = q('#map-location');
    this.mapCloseButton = q<HTMLButtonElement>('#btn-map-close');
    this.mapScrimEl = q('#map-scrim');

    this.titlePoemEl = q('#title-poem');
    this.titleSeasonLineEl = q('#title-season-line');
    this.zoneNameEl = q('#zone-name');
    this.zoneSubEl = q('#zone-sub');
    this.zoneMarkEl = q('#zone-mark');
    this.speedNumEl = q('#speed-num');
    this.speedArcEl = this.root.querySelector('#speed-arc') as SVGPathElement;
    this.gearBadgeEl = q('#gear-badge');
    this.boostFillEl = q('#boost-fill');
    this.surfaceLabelEl = q('#surface-label');
    this.skillPillEl = q('#skill-pill');
    this.skillTextEl = q('#skill-text');
    this.skillComboEl = q('#skill-combo');
    this.tripLogEl = q('#trip-log');
    this.seasonCaptionEl = q('#season-caption');
    this.seasonCaptionNameEl = q('#season-caption-name');
    this.seasonCaptionPoemEl = q('#season-caption-poem');
    this.raceHudEl = q('#race-hud');
    this.raceHudTitleEl = q('#race-hud-title');
    this.raceHudRouteEl = q('#race-hud-route');
    this.raceTimeEl = q('#race-time');
    this.raceCpEl = q('#race-cp');
    this.raceRivalEl = q('#race-rival');
    this.countdownEl = q('#race-countdown');
    this.abortRaceButton = q<HTMLButtonElement>('#btn-abort-race');
    this.pauseSeasonEl = q('#pause-season');
    this.pauseCarEl = q('#pause-car');
    this.pauseFameEl = q('#pause-fame');
    this.pauseCreditsEl = q('#pause-credits');
    this.radioSwitch = q<HTMLButtonElement>('#set-radio');
    this.muteSwitch = q<HTMLButtonElement>('#set-mute');
    this.motionSwitch = q<HTMLButtonElement>('#set-motion');
    this.photoNoticeEl = q('#photo-notice');

    this.achievementCountEl = q('#ach-count');
    this.achievementMeterEl = q('#ach-meter-fill');
    this.achievementToastEl = q('#achievement-toast');
    this.achievementToastSealEl = q('#ach-toast-seal');
    this.achievementToastSmallEl = q('#ach-toast-small');
    this.achievementToastTitleEl = q('#ach-toast-title');
    this.achievementToastDetailEl = q('#ach-toast-detail');

    this.seasonCards = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-season]'));
    this.carCards = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-vehicle]'));
    this.tabButtons = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-tab]'));
    this.tabPanels = Array.from(this.root.querySelectorAll<HTMLElement>('[data-panel]'));
    this.planSections = Array.from(this.root.querySelectorAll<HTMLDetailsElement>('details.plan-section'));
    this.raceCards = Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-race]'));
    this.stuntCells = Array.from(this.root.querySelectorAll<HTMLElement>('[data-stunt]'));
    this.achievementRows = Array.from(this.root.querySelectorAll<HTMLElement>('[data-achievement]'));
    this.achievementGroupCountEls = Array.from(
      this.root.querySelectorAll<HTMLElement>('[data-ach-group-count]'),
    );
  }

  private bindEvents(): void {
    this.minimapButton.addEventListener('click', (event) => {
      event.stopPropagation();
      this.cb.onMapToggle();
    });
    this.mapCloseButton.addEventListener('click', (event) => {
      event.stopPropagation();
      this.cb.onMapToggle();
    });
    this.mapScrimEl.addEventListener('click', () => this.cb.onMapToggle());
    this.root.querySelector('#btn-start-game')?.addEventListener('click', (event) => {
      event.stopPropagation();
      this.cb.onStartGame();
    });
    this.titleScreen.addEventListener('click', () => {
      if (this.lastMode === 'title') this.cb.onStartGame();
    });
    this.pauseButton.addEventListener('click', () => this.cb.onOpenMenu());
    this.pauseClose.addEventListener('click', () => this.cb.onResume());
    this.btnOpenPlanner.addEventListener('click', () => this.setMenuView('planner', 'journey'));
    this.btnOpenEvents.addEventListener('click', () => this.setMenuView('planner', 'events'));
    this.btnOpenSettings.addEventListener('click', () => this.setMenuView('planner', 'settings'));
    this.btnBackHome.addEventListener('click', () => this.setMenuView('home'));

    // 一次只展开一章路书；旧版浏览器没有 details[name] 互斥时也保持一致。
    this.planSections.forEach((section) => {
      section.addEventListener('toggle', () => {
        if (!section.open) return;
        for (const other of this.planSections) {
          if (other !== section) other.open = false;
        }
      });
    });

    this.tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activateTab(btn.dataset.tab as MenuTab);
      });
    });

    this.seasonCards.forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.season as SeasonId;
        this.cb.onSeasonChange(id);
        this.cb.onResume();
      });
    });

    this.carCards.forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.vehicle;
        if (!id) return;
        this.cb.onVehicleChange(id);
        this.cb.onResume();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-tp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [x, z, heading] = (btn.dataset.tp || '').split(',').map(Number);
        if (Number.isFinite(x) && Number.isFinite(z)) {
          this.cb.onTeleport(x, z, Number.isFinite(heading) ? heading : undefined);
          this.cb.onResume();
        }
      });
    });

    this.raceCards.forEach((card) => {
      card.addEventListener('click', () => {
        const raceId = card.dataset.race as RaceEventId | undefined;
        if (!raceId) return;
        this.cb.onStartRace(raceId);
        this.cb.onResume();
      });
    });
    this.abortRaceButton.addEventListener('click', () => this.cb.onAbortRace());
    this.root.querySelector('#btn-enter-photo')?.addEventListener('click', () => {
      this.cb.onTogglePhoto();
    });
    this.root.querySelector('#btn-reset-car')?.addEventListener('click', () => {
      this.cb.onResetCar();
      this.cb.onResume();
    });
    this.root.querySelector('#btn-title')?.addEventListener('click', () => {
      this.cb.onReturnToTitle();
    });

    this.radioSwitch.addEventListener('click', () => {
      this.radioEnabled = !this.radioEnabled;
      this.syncSwitches();
      this.cb.onToggleRadio(this.radioEnabled);
    });
    this.muteSwitch.addEventListener('click', () => {
      this.muted = !this.muted;
      this.syncSwitches();
      this.cb.onToggleMute(this.muted);
    });
    this.motionSwitch.addEventListener('click', () => {
      this.reducedMotion = !this.reducedMotion;
      this.syncSwitches();
      this.cb.onToggleReducedMotion(this.reducedMotion);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const filter = btn.dataset.filter as PhotoFilter;
        this.setPhotoFilter(filter);
        this.cb.onPhotoFilterChange(filter);
      });
    });
    this.root.querySelector('#btn-snapshot')?.addEventListener('click', () => {
      this.cb.onTakeSnapshot();
    });
    this.root.querySelector('#btn-exit-photo')?.addEventListener('click', () => {
      this.cb.onTogglePhoto();
    });

    this.pauseScreen.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (event.target === this.pauseScreen || target?.classList.contains('pause-scrim')) {
        if (!this.handleMenuBack()) this.cb.onResume();
      }
    });

    // 触屏按键：按住即输入，抬起/取消/移出立即释放
    this.touchPad
      .querySelectorAll<HTMLButtonElement>('[data-touch]')
      .forEach((btn) => {
        const key = btn.dataset.touch as
          | 'throttle'
          | 'brake'
          | 'left'
          | 'right'
          | 'handbrake';
        const release = () => {
          btn.classList.remove('pressed');
          this.cb.onTouchInput(key, false);
        };
        btn.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          try {
            btn.setPointerCapture(event.pointerId);
          } catch {
            // ignore
          }
          btn.classList.add('pressed');
          this.cb.onTouchInput(key, true);
        });
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointercancel', release);
        btn.addEventListener('lostpointercapture', release);
      });
  }

  private syncSwitches(): void {
    this.radioSwitch.setAttribute('aria-checked', String(this.radioEnabled));
    this.muteSwitch.setAttribute('aria-checked', String(this.muted));
    this.motionSwitch.setAttribute('aria-checked', String(this.reducedMotion));
    this.radioSwitch.classList.toggle('on', this.radioEnabled);
    this.muteSwitch.classList.toggle('on', this.muted);
    this.motionSwitch.classList.toggle('on', this.reducedMotion);
  }

  private activateTab(tab: MenuTab): void {
    this.currentTab = tab;
    this.tabButtons.forEach((btn) => {
      const on = btn.dataset.tab === tab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    this.tabPanels.forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.panel === tab);
    });
  }

  private applyMenuView(): void {
    const planner = this.menuView === 'planner';
    this.pauseHomeEl.hidden = planner;
    this.pausePlannerEl.hidden = !planner;
    this.pausePanel.classList.toggle('is-planner', planner);
  }

  private focusMenuView(): void {
    const target = this.menuView === 'home' ? this.pauseClose : this.btnBackHome;
    window.setTimeout(() => target.focus(), 40);
  }

  public setMenuView(view: MenuView, tab?: MenuTab): void {
    this.menuView = view;
    if (tab) {
      this.currentTab = tab;
      this.activateTab(tab);
    }
    this.applyMenuView();
    if (this.lastMode === 'menu') this.focusMenuView();
  }

  /** 从子页面返回到暂歇页；若已在暂歇页则返回 false。 */
  public handleMenuBack(): boolean {
    if (this.lastMode !== 'menu' || this.menuView !== 'planner') return false;
    this.setMenuView('home');
    return true;
  }

  /** 所在域与旅途提示都只在抵达时短暂出现一次。 */
  private showZoneBadge(): void {
    this.zoneBadgeEl.classList.remove('visible');
    void this.zoneBadgeEl.offsetWidth;
    this.zoneBadgeEl.classList.add('visible');
    if (this.zoneBadgeTimer !== null) window.clearTimeout(this.zoneBadgeTimer);
    this.zoneBadgeTimer = window.setTimeout(() => {
      this.zoneBadgeEl.classList.remove('visible');
      this.zoneBadgeTimer = null;
    }, 5200);
  }

  private showModeHintOnce(): void {
    if (this.modeHintShown) return;
    this.modeHintShown = true;
    this.modeHintEl.classList.add('visible');
    if (this.modeHintTimer !== null) window.clearTimeout(this.modeHintTimer);
    this.modeHintTimer = window.setTimeout(() => {
      this.modeHintEl.classList.remove('visible');
      this.modeHintTimer = null;
    }, 9000);
  }

  public setMode(mode: GameMode): void {
    const previousMode = this.lastMode;
    this.lastMode = mode;
    this.root.classList.remove('mode-title', 'mode-driving', 'mode-menu', 'mode-photo');
    this.root.classList.add(`mode-${mode}`);
    this.titleScreen.inert = mode !== 'title';
    this.driveLayer.inert = mode !== 'driving' || this.hudHidden;
    this.pauseScreen.inert = mode !== 'menu';
    this.photoUi.inert = mode !== 'photo';

    if (mode === 'menu') {
      this.activateTab(this.currentTab);
      this.syncSwitches();
      this.applyMenuView();
      this.focusMenuView();
    } else if (mode === 'photo') {
      this.photoUi.querySelector<HTMLElement>('.photo-exit')?.focus();
    } else {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    }

    if (mode === 'driving' && previousMode !== 'driving') {
      this.showZoneBadge();
      this.showModeHintOnce();
    }
    if (mode === 'title') {
      this.modeHintShown = false;
    }
  }

  public setHudHidden(hidden: boolean): void {
    this.hudHidden = hidden;
    this.root.classList.toggle('hud-hidden', hidden);
    this.driveLayer.inert = this.lastMode !== 'driving' || hidden;
    if (hidden) {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    }
  }

  public setSeasonActive(id: SeasonId): void {
    const cfg = SEASONS[id];
    this.seasonCards.forEach((card) => {
      card.classList.toggle('active', card.dataset.season === id);
    });
    this.pauseSeasonEl.textContent = cfg.name;
    this.titlePoemEl.textContent = cfg.poem;
    this.titleSeasonLineEl.textContent = cfg.name;
  }

  public renderCarDrawer(vehicleId: string): void {
    const spec = VEHICLES.find((v) => v.id === vehicleId) ?? VEHICLES[0];
    this.carCards.forEach((card) => {
      card.classList.toggle('active', card.dataset.vehicle === vehicleId);
    });
    this.pauseCarEl.textContent = `${spec.brand} · ${spec.model}`;
  }

  public setRadioState(enabled: boolean): void {
    this.radioEnabled = enabled;
    this.syncSwitches();
  }

  public setMuteState(muted: boolean): void {
    this.muted = muted;
    this.syncSwitches();
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    this.syncSwitches();
  }

  public setPhotoFilter(filter: PhotoFilter): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.filter === filter);
    });
  }

  public setRaceActive(active: boolean): void {
    this.root.classList.toggle('race-on', active);
    if (!active && !this.achievementToastActive) this.showNextAchievementToast();
  }

  public setRaceEvent(event: RaceEventDef | null): void {
    this.raceEvent = event;
    if (!event) return;
    this.raceHudTitleEl.textContent = event.kicker;
    this.raceHudRouteEl.textContent = event.name;
  }

  public setMapOpen(open: boolean): void {
    if (this.mapOpen === open) return;
    this.mapOpen = open;
    this.root.classList.toggle('map-open', open);
    this.mapScreenEl.hidden = !open;
    if (open) {
      this.lastMapDraw = 0;
      this.mapCloseButton.focus({ preventScroll: true });
    } else {
      this.mapCloseButton.blur();
    }
  }

  public isMapOpen(): boolean {
    return this.mapOpen;
  }

  private drawMaps(t: TelemetryState, progress: GameProgress): void {
    const nowMs = performance.now();
    if (nowMs - this.lastMapDraw < 90) return;
    this.lastMapDraw = nowMs;
    const raceEvent = progress.raceActive ? this.raceEvent : null;
    drawMinimap(
      this.minimapCanvas,
      { x: t.x, z: t.z, headingRad: t.headingRad },
      raceEvent, progress.raceCheckpointIdx, progress.raceActive,
    );
    if (this.mapOpen) {
      drawFullMap(this.mapCanvas, {
        player: { x: t.x, z: t.z, headingRad: t.headingRad },
        raceEvent, nextCheckpoint: progress.raceCheckpointIdx,
        raceActive: progress.raceActive,
        locationName: this.zoneNameEl.textContent ?? '',
      });
      this.mapLocationEl.textContent = this.zoneNameEl.textContent ?? '青川';
    }
  }

  public refreshProgression(progress: GameProgress, activeRaceId: RaceEventId | null): void {
    for (const card of this.raceCards) {
      const id = card.dataset.race as RaceEventId;
      const record = progress.raceRecords[id];
      const bestEl = card.querySelector<HTMLElement>('.race-best');
      const starsEl = card.querySelector<HTMLElement>('.race-stars');
      const goEl = card.querySelector<HTMLElement>('.race-go');
      card.classList.toggle('active', id === activeRaceId);
      card.classList.toggle('has-record', !!record);
      if (bestEl) bestEl.textContent = record ? `最佳 ${formatTime(record.bestTimeSec)}${record.bestPlace ? ` · 第${record.bestPlace}名` : ''}` : '尚无战绩';
      if (starsEl) starsEl.textContent = record ? formatStars(record.bestStars) : '☆☆☆';
      if (goEl) goEl.textContent = id === activeRaceId ? '重开 ↻' : '发车 →';
    }
    this.abortRaceButton.hidden = activeRaceId === null;

    for (const cell of this.stuntCells) {
      const id = cell.dataset.stunt ?? '';
      const stunt = PR_STUNTS.find((item) => item.id === id);
      if (!stunt) continue;
      const record = progress.stuntRecords[id];
      const kind = STUNT_KINDS[stunt.type] ?? { seal: '技', label: '特技' };
      const recordEl = cell.querySelector<HTMLElement>('.stunt-record');
      const starsEl = cell.querySelector<HTMLElement>('.stunt-stars');
      cell.classList.toggle('has-record', !!record && record.stars > 0);
      if (starsEl) starsEl.textContent = record ? formatStars(record.stars) : '☆☆☆';
      if (recordEl) {
        recordEl.textContent = record
          ? `${kind.label} · 最佳 ${formatStuntValue(stunt.unit, record.best)}`
          : `${kind.label} · 一星线 ${formatStuntValue(stunt.unit, stunt.starThresholds[0])}`;
      }
    }

    const unlocked = new Set(progress.unlockedAchievements);
    let count = 0;
    const groupCounts: Record<string, number> = {};
    for (const row of this.achievementRows) {
      const id = row.dataset.achievement ?? '';
      const def = ACHIEVEMENTS.find((item) => item.id === id);
      if (!def) continue;
      const on = unlocked.has(id);
      row.classList.toggle('unlocked', on);
      const stateEl = row.querySelector<HTMLElement>('.ach-state');
      if (stateEl) stateEl.textContent = on ? '已立' : '未立';
      if (on) {
        count++;
        groupCounts[def.category] = (groupCounts[def.category] ?? 0) + 1;
      }
    }
    this.achievementCountEl.textContent = `已立 ${count} / ${ACHIEVEMENTS.length}`;
    const percent = ACHIEVEMENTS.length === 0 ? 0 : Math.round((count / ACHIEVEMENTS.length) * 100);
    this.achievementMeterEl.style.width = `${percent}%`;
    for (const el of this.achievementGroupCountEls) {
      const category = el.dataset.achGroupCount ?? '';
      const total = ACHIEVEMENTS.filter((item) => item.category === category).length;
      el.textContent = `${groupCounts[category] ?? 0} / ${total}`;
    }
  }

  public announceAchievement(def: AchievementDef): void {
    this.achievementQueue.push(def);
    if (!this.achievementToastActive) this.showNextAchievementToast();
  }

  private showNextAchievementToast(): void {
    const next = this.root.classList.contains('race-on') ? undefined : this.achievementQueue.shift();
    if (!next) {
      this.achievementToastActive = false;
      this.achievementToastEl.classList.remove('visible');
      return;
    }
    this.achievementToastActive = true;
    const category = ACHIEVEMENT_CATEGORIES.find((item) => item.id === next.category)?.label ?? '行旅';
    this.achievementToastSealEl.textContent = next.seal;
    this.achievementToastSmallEl.textContent = `山河功业 · ${category} · 已立`;
    this.achievementToastTitleEl.textContent = next.title;
    this.achievementToastDetailEl.textContent = `清望 +${next.rewardFame.toLocaleString('zh-CN')} · 青蚨 +${next.rewardCredits.toLocaleString('zh-CN')}`;
    this.achievementToastEl.classList.remove('visible');
    void this.achievementToastEl.offsetWidth;
    this.achievementToastEl.classList.add('visible');
    if (this.achievementToastTimer !== null) window.clearTimeout(this.achievementToastTimer);
    this.achievementToastTimer = window.setTimeout(() => {
      this.achievementToastEl.classList.remove('visible');
      this.achievementToastTimer = window.setTimeout(() => {
        this.achievementToastTimer = null;
        this.showNextAchievementToast();
      }, 340);
    }, 3400);
  }

  public setCountdown(text: string | null, place?: number): void {
    this.root.classList.toggle('countdown-open', text !== null);
    this.root.classList.toggle('countdown-event', text === '出发' || text === '完赛');
    if (!text) {
      this.countdownEl.classList.remove('visible', 'pop');
      this.countdownEl.textContent = '';
      return;
    }
    this.countdownEl.textContent = text;
    if (place) {
      const result = document.createElement('small');
      result.textContent = place === 1 ? '冠军' : `第 ${place} 名`;
      this.countdownEl.append(result);
    }
    this.countdownEl.classList.remove('pop');
    void this.countdownEl.offsetWidth;
    this.countdownEl.classList.add('visible', 'pop');
  }

  public showPhotoNotice(text: string): void {
    this.photoNoticeEl.textContent = text;
    this.photoNoticeEl.classList.remove('visible');
    void this.photoNoticeEl.offsetWidth;
    this.photoNoticeEl.classList.add('visible');
    if (this.photoNoticeTimer !== null) window.clearTimeout(this.photoNoticeTimer);
    this.photoNoticeTimer = window.setTimeout(() => {
      this.photoNoticeEl.classList.remove('visible');
      this.photoNoticeTimer = null;
    }, 2400);
  }

  public showSeasonCaption(id: SeasonId): void {
    const cfg = SEASONS[id];
    this.seasonCaptionNameEl.textContent = cfg.name;
    this.seasonCaptionPoemEl.textContent = cfg.poem;
    this.seasonCaptionEl.classList.remove('visible');
    // 强制回流以重启动画
    void this.seasonCaptionEl.offsetWidth;
    this.seasonCaptionEl.classList.add('visible');
    if (this.seasonCaptionTimer !== null) window.clearTimeout(this.seasonCaptionTimer);
    this.seasonCaptionTimer = window.setTimeout(() => {
      this.seasonCaptionEl.classList.remove('visible');
      this.seasonCaptionTimer = null;
    }, 2800);
  }

  public pushLog(
    title: string,
    detail = '',
    options: { stamp?: string; tone?: 'gold' | 'teal' | 'red' } = {},
  ): void {
    const { stamp = '记', tone = 'gold' } = options;
    const item = document.createElement('div');
    item.className = `log-item tone-${tone}`;
    const stampEl = document.createElement('span');
    stampEl.className = 'log-stamp';
    stampEl.textContent = stamp;
    const body = document.createElement('div');
    body.className = 'log-copy';
    const strong = document.createElement('b');
    strong.textContent = title;
    body.appendChild(strong);
    if (detail) {
      const small = document.createElement('small');
      small.textContent = detail;
      body.appendChild(small);
    }
    item.append(stampEl, body);
    this.tripLogEl.appendChild(item);
    while (this.tripLogEl.children.length > 2) {
      this.tripLogEl.firstElementChild?.remove();
    }
    requestAnimationFrame(() => item.classList.add('visible'));
    window.setTimeout(() => {
      item.classList.remove('visible');
      window.setTimeout(() => item.remove(), 420);
    }, 4400);
  }

  public update(
    t: TelemetryState,
    progress: GameProgress,
    standing: { place: number; count: number; gap: string } | null,
  ): void {
    const kmh = Math.max(0, Math.round(t.speedKmh));
    if (kmh !== this.lastSpeed) {
      this.lastSpeed = kmh;
      this.speedNumEl.textContent = String(kmh);
      const pct = Math.min(100, (kmh / 320) * 100);
      this.speedArcEl.style.strokeDashoffset = String(100 - pct);
    }
    if (this.gearBadgeEl.textContent !== t.gear) {
      this.gearBadgeEl.textContent = t.gear;
    }
    this.boostFillEl.style.width = `${Math.max(0, Math.min(100, t.boostCharge))}%`;
    if (this.surfaceLabelEl.textContent !== t.surfaceLabel) {
      this.surfaceLabelEl.textContent = t.surfaceLabel;
    }
    this.speedHudEl.classList.toggle('is-boosting', t.boosting);

    // 所在域（抵达新区域时出现片刻，不长期占据画面）
    let zone = t.surface === 'tunnel' && Math.abs(t.x - WEST_TUNNEL.x) < 12 &&
      t.z > WEST_TUNNEL.start - 5 && t.z < WEST_TUNNEL.end + 5
      ? { name: '栖霞隧道', sub: '快速环路 · 穿山灯廊' }
      : ZONE_DEFAULT[t.surface];
    if (!zone) {
      let best = Infinity;
      let name = '';
      let sub = '';
      for (const lm of LANDMARKS) {
        const dx = t.x - lm.x;
        const dz = t.z - lm.z;
        const dist = dx * dx + dz * dz;
        if (dist < best && dist < 190 * 190) {
          best = dist;
          name = lm.name;
          sub = lm.subtitle;
        }
      }
      if (!name) {
        if (t.y > 15) {
          name = '岚山山脊';
          sub = '高岭长坡 · 风过松涛';
        } else if (t.z < -330) {
          name = '北岚山麓';
          sub = '山道盘桓 · 云雾茶垄';
        } else if (t.x > 330) {
          name = '梦华千宫';
          sub = '千宫灯火 · 云外殿阁';
        } else {
          name = '霁溪近郊';
          sub = '三江原野 · 青石古道';
        }
      }
      zone = { name, sub };
    }
    const zoneKey = `${zone.name}|${zone.sub}`;
    if (zoneKey !== this.zoneKey) {
      this.zoneKey = zoneKey;
      this.zoneNameEl.textContent = zone.name;
      this.zoneSubEl.textContent = zone.sub;
      const seal =
        Array.from(zone.name).find((char) => /[\u3400-\u9fff]/.test(char)) ??
        zone.name.charAt(0);
      this.zoneMarkEl.textContent = seal;
      this.showZoneBadge();
    }

    // 连携 / 特技
    const showSkill = progress.activeSkillTimer > 0 && progress.activeSkillName !== '';
    this.skillPillEl.classList.toggle('visible', showSkill);
    if (showSkill) {
      this.skillTextEl.textContent = `${progress.activeSkillName} +${Math.round(progress.skillPoints)}`;
      this.skillComboEl.textContent = `×${progress.activeSkillCombo.toFixed(1)}`;
    }

    // 计时赛
    this.raceHudEl.classList.toggle('visible', progress.raceActive);
    if (progress.raceActive) {
      const total = this.raceEvent?.checkpoints.length ?? RACE_EVENTS[0].checkpoints.length;
      this.raceTimeEl.textContent = formatTime(progress.raceTimeSec);
      this.raceCpEl.textContent = `检查点 ${Math.min(progress.raceCheckpointIdx + 1, total)} / ${total}`;
      if (standing) {
        this.raceRivalEl.textContent = `${standing.place}/${standing.count} · ${standing.gap}`;
      }
    }

    // 暂停菜单里的行囊数据
    const fame = `清望 ${progress.fame.toLocaleString('zh-CN')}`;
    const credits = `青蚨 ${progress.credits.toLocaleString('zh-CN')}`;
    if (fame !== this.lastFame) {
      this.lastFame = fame;
      this.pauseFameEl.textContent = fame;
    }
    if (credits !== this.lastCredits) {
      this.lastCredits = credits;
      this.pauseCreditsEl.textContent = credits;
    }

    this.drawMaps(t, progress);
  }
}

