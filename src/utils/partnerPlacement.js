/* ===========================================================================
 * 新伴侶（再婚、同居、交往）放在哪裡
 *
 * 把一個自由擴充的人疊到案主身上就會連成伴侶。以前一律沿著「放開的方向」
 * 推開 70px，結果：
 *   - 案主已經有配偶在右邊，從右邊放 → 新伴侶疊在原配偶上，兩條婚姻線完全重合；
 *   - 從下面放 → 壓到孫輩，婚姻線斜斜穿過他們。
 * 這裡改成：新伴侶一律排在跟對方同一排，先試放開的那一側，那一側被擋住
 * （有人佔著，或婚姻線會穿過別人）就換另一側，一格一格往外找。
 * =========================================================================== */

export const PARTNER_STEP = 70;

/**
 * target    — 對方（被疊到的人）的座標 { x, y }
 * dropX     — 放開時新伴侶的 x（用來決定先試哪一側）
 * obstacles — 畫布上其他人的座標 [{ x, y }]（不含對方與新伴侶自己）
 * size      — 符號邊長；radius = size / 2
 * 回傳新伴侶的座標；兩側都找不到空位就退回「放開那一側的第一格」。
 */
export const placePartner = ({ target, dropX, obstacles = [], size = 36, step = PARTNER_STEP, maxSteps = 6 }) => {
  const r = size / 2;
  const pad = 8;
  const free = (x) => !obstacles.some(o => {
    // 符號本身疊到
    if (Math.abs(o.x - x) < size + pad && Math.abs(o.y - target.y) < size + pad) return true;
    // 婚姻線（同一排的橫線）穿過
    const lo = Math.min(target.x, x), hi = Math.max(target.x, x);
    return Math.abs(o.y - target.y) < r && o.x > lo && o.x < hi;
  });
  const first = dropX >= target.x ? 1 : -1;
  for (const dir of [first, -first]) {
    for (let k = 1; k <= maxSteps; k++) {
      const x = target.x + dir * step * k;
      if (free(x)) return { x, y: target.y };
    }
  }
  return { x: target.x + first * step, y: target.y };
};
