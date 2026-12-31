import { describe, it, expect } from 'vitest';
import { followLayout } from '../followLayout';
import { buildFamily } from '../familyLayout';

const M = { gender: 'M', partner: 'married', g3Str: '', isMulti: false };
const F = { gender: 'F', partner: 'none', g3Str: '', isMulti: false };
const at = (cfg) => Object.fromEntries(
  buildFamily({ gen2Cfg: cfg }).nodes.map(n => [n.id, { x: n.dx, y: n.dy }]),
);
const pick = (all, ids) => Object.fromEntries(ids.map(id => [id, all[id]]));

describe('followLayout', () => {
  it('停在舊自動位置的人，子女增加後跟到新的自動位置', () => {
    const before = [M, F], after = [M, F, { ...F, gender: 'M' }];
    const pinned = pick(at(before), ['c0', 's0', 'c1']);
    const next = followLayout({ oldCfg: before, nextCfg: after, newToOld: [0, 1, -1], positions: pinned });
    expect(next).toEqual(pick(at(after), ['c0', 's0', 'c1']));
  });

  it('使用者自己拉出來的偏移保留', () => {
    const before = [F], after = [F, F];
    const d = at(before).c0;
    const next = followLayout({ oldCfg: before, nextCfg: after, newToOld: [0, -1], positions: { c0: { x: d.x + 7, y: d.y + 40 } } });
    expect(next.c0).toEqual({ x: at(after).c0.x + 7, y: at(after).c0.y + 40 });
  });

  it('夫妻被搬過後新增第三代，排在夫妻實際位置下方', () => {
    const before = [M], after = [{ ...M, g3Str: '男女' }];
    const d = at(before);
    const moved = { c0: { x: d.c0.x - 100, y: d.c0.y }, s0: { x: d.s0.x - 100, y: d.s0.y } };
    const next = followLayout({ oldCfg: before, nextCfg: after, positions: moved });
    const n = at(after);
    expect(next.g0_0).toEqual({ x: n.g0_0.x - 100, y: n.g0_0.y });
    expect(next.g0_1).toEqual({ x: n.g0_1.x - 100, y: n.g0_1.y });
  });

  it('前面插入一個人時，偏移跟著原本那個人（不是跟著索引）', () => {
    const before = [F], after = [{ ...F, gender: 'M' }, F];
    const d = at(before).c0;
    // 呼叫端已經用 remapGen2Keys 把 c0 改名成 c1
    const next = followLayout({ oldCfg: before, nextCfg: after, newToOld: [-1, 0], positions: { c1: { x: d.x + 5, y: d.y } } });
    expect(next.c1).toEqual({ x: at(after).c1.x + 5, y: at(after).c1.y });
    expect(next.c0).toBeUndefined();
  });

  it('沒有拖過任何人時原樣回傳', () => {
    const positions = {};
    expect(followLayout({ oldCfg: [F], nextCfg: [F, F], newToOld: [0, -1], positions })).toBe(positions);
  });
});

// 實際回報的情境：長子與他的孩子帶著舊座標，接著幫次子輸入四個子女
describe('輸入次子的第三代時，長子一家不能卡在原位', () => {
  const u = (g3Str) => ({ gender: 'M', partner: 'married', g3Str, isMulti: false });

  it('夫妻不相疊、兩家的孩子不黏在一起', () => {
    let cfg = [u('1'), u('')];
    let pos = { c0: { x: 268, y: 160 }, g0_0: { x: 313, y: 240 } };
    for (const g3 of ['1', '11', '111', '1111']) {
      const next = [cfg[0], u(g3)];
      pos = followLayout({ oldCfg: cfg, nextCfg: next, positions: pos });
      cfg = next;
    }
    const nodes = buildFamily({ gen2Cfg: cfg }).nodes;
    const at = (id) => pos[id]?.x ?? nodes.find(n => n.id === id).dx;
    expect(at('s0') - at('c0')).toBeGreaterThanOrEqual(64);
    expect(at('g1_0') - at('g0_0')).toBeGreaterThanOrEqual(100);
  });
});
