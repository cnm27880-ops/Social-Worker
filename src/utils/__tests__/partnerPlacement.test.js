import { describe, it, expect } from 'vitest';
import { placePartner } from '../partnerPlacement';

const target = { x: 100, y: 100 };

describe('placePartner', () => {
  it('旁邊沒人：放在放開的那一側，跟對方同一排', () => {
    expect(placePartner({ target, dropX: 130 })).toEqual({ x: 170, y: 100 });
    expect(placePartner({ target, dropX: 60 })).toEqual({ x: 30, y: 100 });
  });
  it('放開的那一側已經有配偶：換到另一側，不疊在原配偶上', () => {
    const spouse = { x: 164, y: 100 };
    expect(placePartner({ target, dropX: 130, obstacles: [spouse] })).toEqual({ x: 30, y: 100 });
  });
  it('婚姻線會穿過別人也不行：右邊再遠一點也跳過', () => {
    const spouse = { x: 164, y: 100 };
    const r = placePartner({ target, dropX: 140, obstacles: [spouse] });
    expect(r.x).toBeLessThan(target.x);
  });
  it('從下方放（dropX 幾乎在正上方）也不會壓到下一排的孫輩', () => {
    const grandkid = { x: 80, y: 180 };
    const r = placePartner({ target, dropX: 105, obstacles: [grandkid] });
    expect(r.y).toBe(100);
  });
  it('兩側都被擋住：退回放開那一側的第一格', () => {
    const wall = [-5, 30, 170, 240, 310, 380, 450, 520].map(x => ({ x, y: 100 }));
    expect(placePartner({ target, dropX: 130, obstacles: wall, maxSteps: 2 })).toEqual({ x: 170, y: 100 });
  });
});
