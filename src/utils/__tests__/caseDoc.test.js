import { describe, it, expect } from 'vitest';
import {
  alignGen2, alignKids, remapGen2Keys, remapG3Keys, remapExtKidKeys, remapExtG3Keys,
  migrateDoc, INITIAL_DOC,
} from '../caseDoc';

describe('alignGen2', () => {
  it('在最前面插一個人，原本的人整批往後對', () => {
    expect(alignGen2(['F', 'M', 'M'], ['M', 'F', 'M', 'M'])).toEqual([-1, 0, 1, 2]);
  });
});

describe('remapGen2Keys', () => {
  const doc = {
    ...INITIAL_DOC,
    ages: { c0: '82年次', c1: '35' },
    texts: [
      { id: 't1', x: 0, y: 0, text: '長女', fontSize: 14, anchor: { id: 'c0', side: 'bottom' } },
      { id: 't2', x: 9, y: 9, text: '次子', fontSize: 14, anchor: { id: 'c1', side: 'left' } },
      { id: 't3', x: 0, y: 0, text: '父', fontSize: 14, anchor: { id: 'fa', side: 'top' } },
      { id: 't4', x: 0, y: 0, text: '備註', fontSize: 14 },
    ],
  };

  it('插人時，年齡與標籤跟著人搬', () => {
    const patch = remapGen2Keys(doc, [-1, 0, 1]);
    expect(patch.ages).toEqual({ c1: '82年次', c2: '35' });
    expect(patch.texts[0].anchor.id).toBe('c1');
    expect(patch.texts[1].anchor.id).toBe('c2');
    expect(patch.texts[2]).toBe(doc.texts[2]);
    expect(patch.texts[3]).toBe(doc.texts[3]);
  });

  it('人被刪掉時，標籤解開但留著', () => {
    const patch = remapGen2Keys(doc, [0]);   // 只留第一個
    expect(patch.texts[1].anchor).toBeUndefined();
    expect(patch.texts[1]).toMatchObject({ x: 9, y: 9, text: '次子' });
  });
});

describe('第一代分居與第二對父母的存檔', () => {
  it('舊存檔沒有第二對父母的欄位，補預設值（關閉）', () => {
    const d = migrateDoc({ g1Status: 'divorced' });
    expect([d.parents2On, d.parents2Type, d.parents2Status]).toEqual([false, 'adopt', 'married']);
  });

  it('分居與第二對父母的設定原樣存回', () => {
    const d = migrateDoc({ g1Status: 'separated', parents2On: true, parents2Type: 'step', parents2Status: 'divorced' });
    expect([d.g1Status, d.parents2On, d.parents2Type, d.parents2Status]).toEqual(['separated', true, 'step', 'divorced']);
  });

  it('不認得的值退回預設，不讓畫面壞掉', () => {
    const d = migrateDoc({ g1Status: 'cohab', parents2Type: 'x', parents2Status: 'none' });
    expect([d.g1Status, d.parents2Type, d.parents2Status]).toEqual(['married', 'adopt', 'married']);
  });

  it('子女清單變動時 p2 跟著人走', () => {
    const cfg = [{ gender: 'F', p2: true }, { gender: 'M' }];
    const newToOld = alignGen2(['F', 'M'], ['M', 'F', 'M']);
    const next = newToOld.map((from, i) => from >= 0 ? cfg[from] : { gender: 'M' });
    expect(next.map(c => !!c.p2)).toEqual([false, true, false]);
  });
});

describe('migrateDoc', () => {
  it('舊存檔沒有 ageDisplay 時補預設', () => {
    expect(migrateDoc({ ages: { c0: '1' } }).ageDisplay).toBe('raw');
  });
  it('不認得的 ageDisplay 改回預設', () => {
    expect(migrateDoc({ ageDisplay: 'weird' }).ageDisplay).toBe('raw');
  });
  it('壞掉的標籤綁定只丟綁定、保留方塊', () => {
    const doc = migrateDoc({
      texts: [
        { id: 'a', x: 1, y: 2, text: 'x', fontSize: 14, anchor: { id: 'c0', side: 'middle' } },
        { id: 'b', x: 1, y: 2, text: 'y', fontSize: 14, anchor: { id: 'c0', side: 'left' } },
      ],
    });
    expect(doc.texts[0].anchor).toBeUndefined();
    expect(doc.texts[0].text).toBe('x');
    expect(doc.texts[1].anchor).toEqual({ id: 'c0', side: 'left' });
  });
});

describe('alignKids：靠游標位置分辨同性別的插入與刪除', () => {
  it('在同性別的人前面插一個，原本的人往後對', () => {
    // 游標停在剛打的第一個字後面
    expect(alignKids(['M', 'M'], ['M', 'M', 'M'], 1)).toEqual([-1, 0, 1]);
  });
  it('加在最後面，前面的人不動', () => {
    expect(alignKids(['M', 'M'], ['M', 'M', 'M'], 3)).toEqual([0, 1, -1]);
  });
  it('刪掉最前面那個，丟掉的是他的資料', () => {
    expect(alignKids(['M', 'M'], ['M'], 0)).toEqual([1]);
  });
  it('游標對不上（整段貼上）時退回一般對位', () => {
    expect(alignKids(['F'], ['M', 'F'], 2)).toEqual([-1, 0]);
  });
});

describe('插人時資料跟著原本的人走', () => {
  it('擴充連線的兩端跟著第二代搬，人被刪掉就整條拿掉', () => {
    const doc = {
      ...INITIAL_DOC,
      customLinks: [{ id: 'l1', sourceId: 'c0', targetId: 'f1' }, { id: 'l2', sourceId: 'c1', targetId: 'f2' }],
      childLinks: [{ id: 'x', childId: 'f3', lineId: 'l2' }],
    };
    expect(remapGen2Keys(doc, [-1, 0, 1]).customLinks.map(l => l.sourceId)).toEqual(['c1', 'c2']);
    const removed = remapGen2Keys(doc, [0]);
    expect(removed.customLinks.map(l => l.id)).toEqual(['l1']);
    expect(removed.childLinks).toEqual([]);
  });

  it('第三代插人時，已歿標記跟著搬，別房不受影響', () => {
    const doc = { ...INITIAL_DOC, nodeAttrs: { g0_0: { deceased: true }, g1_0: { deceased: true } } };
    expect(Object.keys(remapG3Keys(doc, 0, [-1, 0]).nodeAttrs).sort()).toEqual(['g0_1', 'g1_0']);
  });

  it('第二段關係的子女插人時，整組資料跟著搬', () => {
    const doc = {
      ...INITIAL_DOC,
      customLinks: [{ id: 'l1', sourceId: 'mo', targetId: 'f1' }],
      nodeAttrs: { l1_c0: { deceased: true }, l1_g0_0: { deceased: true }, c0: { deceased: true } },
      famExtras: { 0: { job: '工' }, l1_c0: { job: '農' } },
    };
    const patch = remapExtKidKeys(doc, 'l1', [-1, 0]);
    expect(Object.keys(patch.nodeAttrs).sort()).toEqual(['c0', 'l1_c1', 'l1_g1_0']);
    expect(patch.famExtras).toEqual({ 0: { job: '工' }, l1_c1: { job: '農' } });
    expect(Object.keys(remapExtG3Keys(doc, 'l1', 0, [-1, 0]).nodeAttrs).sort()).toEqual(['c0', 'l1_c0', 'l1_g0_1']);
  });
});
