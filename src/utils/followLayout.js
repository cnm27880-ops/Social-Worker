/* ===========================================================================
 * 改子女時，讓「拖過的人」跟著新排版走
 *
 * 拖過（手機上點一下手指晃到也算）的人，座標會記在 positions 裡，之後不再
 * 自動排版。子女一增減，其他人往兩邊讓位，他們卻留在原地 → 疊在一起、
 * 夫妻跟自己的子女分開。這裡在改第二代／第三代的同一步把座標一起搬：
 *
 *   新座標 = 原座標 +（新的自動位置 − 舊的自動位置）
 *
 * 使用者自己拉出來的相對偏移會保留。第一代父母不在這裡處理（centeredG1）。
 * =========================================================================== */
import { buildFamily } from './familyLayout';
import { parseGenders } from './helpers';

const layoutOf = (gen2Cfg) =>
  new Map(buildFamily({ gen2Cfg, parents2On: true }).nodes.map(n => [n.id, n]));

/* 只搬跟著子女清單排版的人：第二代、配偶、第三代、第二對父母 */
const FOLLOWS = /^(?:[cs]\d+|g\d+_\d+|fa2|mo2)$/;

/**
 * @param positions  已經換成「新索引」的座標（見 remapGen2Keys）
 * @param newToOld   新索引 → 舊索引（alignGen2 的結果）；沒給代表索引沒變
 * @returns 新的 positions；不需要改時回傳原物件
 */
export function followLayout({ oldCfg = [], nextCfg = [], newToOld, positions = {} }) {
  const before = layoutOf(oldCfg);
  const after = layoutOf(nextCfg);
  const oldIdx = (i) => (newToOld ? newToOld[i] : i);
  const oldId = (id) => {
    const m = /^([csg])(\d+)(_\d+)?$/.exec(id);
    if (!m) return id;
    const from = oldIdx(Number(m[2]));
    return from >= 0 ? `${m[1]}${from}${m[3] ?? ''}` : null;
  };

  const next = { ...positions };
  let changed = false;
  const put = (id, value) => { next[id] = value; changed = true; };
  const drop = (id) => { if (id in next) { delete next[id]; changed = true; } };

  for (const [id, p] of Object.entries(positions)) {
    const now = after.get(id);
    if (!now || !FOLLOWS.test(id)) continue;
    const was = before.get(oldId(id));
    if (!was) { drop(id); continue; } // 之前不存在的人，不沿用殘留的舊座標
    const dx = now.dx - was.dx, dy = now.dy - was.dy;
    if (dx || dy) put(id, { x: p.x + dx, y: p.y + dy });
  }

  /* 夫妻被搬過時：剛出現的配偶、有增減的第三代，要排在夫妻實際所在的位置 */
  const offset = (node) => next[node.id]
    ? { x: next[node.id].x - node.dx, y: next[node.id].y - node.dy }
    : { x: 0, y: 0 };
  const placeAt = (node, off) => {
    if (off.x || off.y) put(node.id, { x: node.dx + off.x, y: node.dy + off.y });
  };

  nextCfg.forEach((cfg, i) => {
    const child = after.get(`c${i}`), spouse = after.get(`s${i}`);
    if (!child || !spouse) return;
    if (!before.has(oldId(`s${i}`))) placeAt(spouse, offset(child));

    const was = oldCfg[oldIdx(i)];
    const oldKids = was && was.partner !== 'none' ? parseGenders(was.g3Str).join('') : '';
    const newKids = parseGenders(cfg.g3Str);
    if (oldKids === newKids.join('')) return;
    const a = offset(child), b = offset(spouse);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    newKids.forEach((_, j) => {
      const kid = after.get(`g${i}_${j}`);
      if (!kid) return;
      drop(kid.id);
      placeAt(kid, mid);
    });
  });

  return changed ? next : positions;
}
