import { describe, it, expect } from 'vitest';
import { computeMainLayout, centeredG1 } from '../helpers';

const u = (gender, partner = 'none', g3Str = '') => ({ gender, partner, g3Str, isMulti: false });
const barMid = (units) => {
  const xs = units.map(k => k.x);
  return (Math.min(...xs) + Math.max(...xs)) / 2;
};

// 沒拖過任何人，一邊輸入子女一邊看：父母要一直在手足線正中央
describe('父母跟著手足線置中', () => {
  const cases = {
    最後一位已婚: [u('M'), u('F', 'married')],
    第一位有四個子女: [u('M', 'married', '男女男女'), u('F')],
    第三位有四個子女: [u('M'), u('F'), u('F', 'married', '男女男女')],
    八位未婚: [u('M'), u('F'), u('M'), u('M'), u('F'), u('F'), u('M'), u('F')],
    獨生且已婚: [u('M', 'married', '男女')],
  };
  for (const [name, cfg] of Object.entries(cases)) {
    it(name, () => {
      const { units, fX, mX } = computeMainLayout(cfg);
      expect((fX + mX) / 2).toBeCloseTo(barMid(units));
      expect(centeredG1({}, cfg)).toBeNull();
    });
  }

  it('增加第三代時父母跟著移動', () => {
    const before = computeMainLayout([u('M', 'married'), u('F')]);
    const after = computeMainLayout([u('M', 'married', '男女男女'), u('F')]);
    expect(after.fX).not.toBeCloseTo(before.fX);
  });
});
