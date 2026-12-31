import { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import {
  SZ, R, COUPLE_GAP, SIBLING_GAP, GEN_Y, TEXT_FONT,
  G2_STATUSES, G2_LABELS, G1_STATUSES, G1_LABELS, P2_TYPES, P2_LABELS,
  TEXT_DIRS, TEXT_DIR_LABELS,
  LINE_STYLES, LINE_STYLE_LABELS, LINE_WIDTHS, marriageGeom,
  parseGenders, caretCount, getSmoothPath, getRelativeTitle, getGen2Title,
  computeMainLayout, centeredG1
} from '../utils/helpers';
import CaseBar from './CaseBar';
import ImagePatchPanel from './ImagePatchPanel';
import InfoTip from './InfoTip';
import { SymbolPreview, loadUsage, bumpUsage } from './SymbolPreview';
import {
  BG_X, BG_Y, bgImageBox, clampScale, DEFAULT_OPACITY,
} from '../utils/bgImage';
import {
  NO_EXPORT, ecoRx, ECO_RY, computeCropBox as cropBoxOf, exportBaseName,
  rasterizeAndDownload, printA4 as printSvgA4,
} from '../utils/exportImage';
import {
  resolveText, anchoredXY, snapWhileDragging, detachTextsFrom, duplicateText,
  textCenter, xyForCenter, TEXT_ALIGNS, textAlignOf,
} from '../utils/textBox';
import { displayAge, currentRocYear, parseAgeInput } from '../utils/age';
import { newId } from '../utils/ids';
import { confirmDialog } from '../utils/dialog';
import { placePartner } from '../utils/partnerPlacement';
import { setChildLink, dropChildLinks, childRestPos, dropZones, hitZone, descendantsOf } from '../utils/childLinks';
import { buildFamily } from '../utils/familyLayout';
import { followLayout } from '../utils/followLayout';
import { cycleOnClick, wheelRef } from '../utils/statusBadge';
import {
  STANDALONE_TYPES, standaloneRadius, diamondPath, diamondEdge,
  isPlainLink, LINK_STYLES, LINK_STYLE_LABELS, LINK_STYLE_HINTS, linkStyleOf, linkStrokeSpec,
} from '../utils/standalone';
import TextBoxItem from './TextBoxItem';
import CustomLinkPanel from './CustomLinkPanel';
import {
  SYMBOL_MAP, QUICK_KEYS, QUICK_SYMBOLS,
  halfPath, healthHalvesFor, divisionSegments, kinshipDashFor,
  quarterPath,
  CLINICAL_FILL, CLINICAL_STROKE, CLINICAL_STROKE_W,
  trianglePath, triangleCrossLines,
  zigzagPoints, gapSegments, doubleLineSegments, hatchSegments, distToSegment, DISTANT_DASH,
} from '../utils/symbols';
import { INITIAL_DOC, alignKids, remapGen2Keys, remapG3Keys } from '../utils/caseDoc';

const EXT_COLOR_MODES = ['black', 'blue'];
const EXT_COLOR_LABELS = { black: '一般', blue: '編輯' };

/* 底圖定位框的四個角把手：[x 方向, y 方向]，-1 是左／上，1 是右／下。 */
const BG_HANDLES = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

const GenogramTab = ({
  doc, setField, patchDoc, undo, canUndo, toggleNodeAttr, toggleLineAttr, clearNodeAttrs, clearLineAttr,
  cases, activeCaseId, activeCase, isSaved,
  switchCase, saveCase, renameCase, deleteCase, exportCase, importCase,
    updateCaseMeta, duplicateCase, backupAll, lastBackupAt,
  snapshots, takeSnapshot, restoreSnapshot, removeSnapshot,
  gen2Str, setGen2Str, gen2Cfg, setGen2Cfg,
  indexId, setIndexId,
  cohabMembers, setCohabMembers,
  deceasedIds,
  disabledIds,
  g1Status, setG1Status,
  freeNodes, setFreeNodes,
  customLinks, setCustomLinks
}) => {
  /* --- 案件文件欄位 ---
   * 這些以前是本地 useState，現在讀寫都經過案件文件，才能被復原與自動存檔
   * 涵蓋。setField 回傳的 setter 與 useState 的 setter 同介面，所以下面所有
   * 呼叫點都維持原樣。 */
  const positions = doc.positions,      setPositions = setField('positions');
  const cohabMode = doc.cohabMode,      setCohabMode = setField('cohabMode');
  const cohabSolid = doc.cohabSolid,    setCohabSolid = setField('cohabSolid');
  const ipStyle = doc.ipStyle,          setIpStyle = setField('ipStyle');
  const polygons = doc.polygons,        setPolygons = setField('polygons');

  /* --- 舊圖修補 --- */
  const bgImage = doc.bgImage,          setBgImage = setField('bgImage');
  const bgErase = doc.bgErase,          setBgErase = setField('bgErase');
  const mainFamily = doc.mainFamily,    setMainFamily = setField('mainFamily');

  /* --- 關係線畫法 --- */
  /* --- 第二對父母（收養、繼親、寄養）--- */
  const parents2On = doc.parents2On,           setParents2On = setField('parents2On');
  const parents2Type = doc.parents2Type,       setParents2Type = setField('parents2Type');
  const parents2Status = doc.parents2Status,   setParents2Status = setField('parents2Status');
  const lineStyle = doc.lineStyle,      setLineStyle = setField('lineStyle');
  const lineWidth = doc.lineWidth,      setLineWidth = setField('lineWidth');

  /* --- 純 UI 暫態：不進復原、不存檔 --- */
  const [eraseMode, setEraseMode] = useState(false);
  const [eraseWidth, setEraseWidth] = useState(24);
  const [eraseDraft, setEraseDraft] = useState(null);   // 正在畫的那一筆
  const [eraseCursor, setEraseCursor] = useState(null); // 橡皮擦的預覽圈（純顯示）
  const [bgAdjust, setBgAdjust] = useState(false);      // 底圖定位模式
  const [bgDrag, setBgDrag] = useState(null);           // 正在搬動／縮放底圖
  const [bgCursor, setBgCursor] = useState(null);       // 定位模式的符號大小參考圈
  const [drag, setDrag] = useState(null);
  const [usage, setUsage] = useState(loadUsage);   // 符號使用次數：決定快捷列表內的排序
  const [mode, setMode] = useState(null);
  /* 快捷列表目前選到第幾個（0-based，順序見 QUICK_KEYS）。Q 重新開啟時
   * 從上次的位置繼續，不用每次都從頭數。 */
  const [quickIdx, setQuickIdx] = useState(0);
  const [draftPoly, setDraftPoly] = useState([]);
  const [selectedPolyId, setSelectedPolyId] = useState(null);
  const [dragVertex, setDragVertex] = useState(null);
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenuRef = useRef(null);

  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (e) => { if (!exportMenuRef.current?.contains(e.target)) setExportOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [exportOpen]);

  // 持續同步的 ref，讓 useMemo / useCallback 可讀取最新值，但不觸發多餘的 re-compute
  const freeNodesRef = useRef(freeNodes);
  freeNodesRef.current = freeNodes;
  const positionsRef = useRef(positions);
  positionsRef.current = positions;

  const texts = doc.texts,                    setTexts = setField('texts');
  const textDirection = doc.textDirection,    setTextDirection = setField('textDirection');
  const [selectedTextId, setSelectedTextId] = useState(null);
  const [textDrag, setTextDrag] = useState(null);
  const [textResize, setTextResize] = useState(null);
  const textDragMoved = useRef(false);
  // 拖曳節點放開時瀏覽器仍會補發一次 click；沒有這個旗標，onClick 會把
  // 「剛拖完放手」誤判成「案主／身障／同住／死亡等模式下的一般點擊」，
  // 對剛搬移完位置的節點多蓋一個不該有的標記。
  const nodeDragMoved = useRef(false);
  const [mousePos, setMousePos] = useState(null);

  /* --- 擴充區顏色模式 --- */
  const extColorMode = doc.extColorMode,      setExtColorMode = setField('extColorMode');

  /* --- 年齡與文字編輯狀態 --- */
  const ages = doc.ages,                      setAges = setField('ages');
  const ageDisplay = doc.ageDisplay,          setAgeDisplay = setField('ageDisplay');
  const rocYear = currentRocYear();
  /** 圖上有沒有人填的是民國生年：有才需要「生年 ⇄ 實歲」那顆按鈕。 */
  const hasBirthYears = Object.values(ages).some(v => parseAgeInput(v)?.kind === 'birthYear');
  const [editingAgeId, setEditingAgeId] = useState(null);
  const [editingTextId, setEditingTextId] = useState(null);
  const [editingEcoId, setEditingEcoId] = useState(null);

  const finishEditingText = (id, newText) => {
    setTexts(prev => prev.map(t => t.id === id ? { ...t, text: newText } : t));
    setEditingTextId(null);
  };
  const finishEditingAge = (id, newAge) => {
    setAges(prev => ({ ...prev, [id]: newAge }));
    setEditingAgeId(null);
  };

  /* ===== 畫布互動邏輯 ===== */
  const svgRef = useRef(null);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      /* 選取中的文字方塊：Ctrl+D 複製一份（瀏覽器預設是加書籤，這裡攔下來）、
       * Delete 刪除。要放在下面「帶 Ctrl 一律略過」之前。 */
      if (selectedTextId && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelectedText(selectedTextId);
        return;
      }
      if (selectedTextId && e.key === 'Delete') { deleteText(selectedTextId); return; }
      /* 這裡全是單鍵快捷鍵，帶了 Ctrl／Cmd／Alt 的組合鍵不該落進來——
       * 否則 Ctrl+A（全選）會順手把符號選取打開、Ctrl+S 會偷偷換掉選中的符號。 */
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const quickActive = mode !== null && QUICK_KEYS.includes(mode);
      /* A：開／關快捷列表選取狀態，從上次選到的位置繼續。
       * S／D：只有選取狀態開著時才移動焦點——沒開著按了也不該有反應，
       * 否則使用者搞不清楚現在到底選中了什麼。
       * Q／W／E：案主／同住／年齡三個畫布模式，共用同一個 mode 狀態，
       *   所以天然互斥。清除模式（'clear'）目前沒有入口，見面板那段註解。 */
      if (key === 'a') setMode(quickActive ? null : QUICK_KEYS[quickIdx]);
      if (key === 's' && quickActive) {
        const next = (quickIdx - 1 + QUICK_KEYS.length) % QUICK_KEYS.length;
        setQuickIdx(next); setMode(QUICK_KEYS[next]);
      }
      if (key === 'd' && quickActive) {
        const next = (quickIdx + 1) % QUICK_KEYS.length;
        setQuickIdx(next); setMode(QUICK_KEYS[next]);
      }
      if (key === 'q') setMode(p => p === 'index' ? null : 'index');
      if (key === 'w') setMode(p => p === 'cohab' ? null : 'cohab');
      /* 進入年齡模式順便把年齡打開——要輸入年齡卻看不到年齡是沒有意義的。
       * 離開模式不會關掉顯示，年齡填完仍然留在畫布上。 */
      if (key === 'e') setMode(p => p === 'age' ? null : 'age');
      if (e.key === 'Enter' && mode === 'cohab' && cohabMode === 'poly' && draftPoly.length >= 3) {
        setPolygons(prev => [...prev, { id: newId('pg_'), pts: draftPoly }]); setDraftPoly([]); setMousePos(null);
      }
      if (e.key === 'Enter' && bgAdjust) setBgAdjust(false);
      if (e.key === 'Escape' && draftPoly.length > 0) { setDraftPoly([]); setMousePos(null); }
      if (e.key === 'Escape' && bgAdjust) setBgAdjust(false);
      if (e.key === 'Escape' && mode === 'link') setMode(null);
      /* 定位模式下用方向鍵微調底圖：滑鼠拖曳最小就是一個像素的抖動，
         要把舊圖跟已經畫好的符號對齊時，一格一格推才對得準。 */
      if (bgAdjust && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const d = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0;
        const dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0;
        setBgImage(p => p ? {
          ...p,
          x: Math.max(0, (p.x ?? BG_X) + dx),
          y: Math.max(0, (p.y ?? BG_Y) + dy),
        } : p);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  // 複製用到的吸附位置由 texts／positions／freeNodes 算出，三者變了都要換新的 handler
  }, [draftPoly, mode, cohabMode, quickIdx, bgAdjust, setBgImage, selectedTextId, texts, positions, freeNodes]);

  /* 第二代的人數／配偶／第三代一變動，整排子女的寬度就跟著變，父母原本停的
   * 位置就不再是正中央。這裡把「改第二代」與「父母重新置中」寫成同一次更新：
   * 一來位置自動跟上不用每次手動拉，二來復原（Ctrl+Z）是一步回到底。 */
  const applyGen2Cfg = (nextCfg, patch = {}, newToOld) => {
    /* patch 可能自己帶了一份搬遷過的 positions（見 onGen2Change）。要算在
       那一份上面，否則下面補 fa/mo 時會用舊的整包蓋回去。 */
    const startPositions = patch.positions ?? positions;
    // 先讓拖過的第二、三代跟著新排版走，父母再依他們的實際位置置中
    const basePositions = followLayout({ oldCfg: gen2Cfg, nextCfg, newToOld, positions: startPositions });
    const g1 = centeredG1(basePositions, nextCfg);
    patchDoc({
      ...patch,
      gen2Cfg: nextCfg,
      ...(basePositions !== startPositions ? { positions: basePositions } : {}),
      ...(g1 ? { positions: { ...basePositions, fa: g1.fa, mo: g1.mo } } : {}),
    }, 'gen2cfg');
  };

  /* 子女清單變動：先把新舊索引對位，再讓每個人的設定與所有以索引為 key 的
     資料（標記、年齡、座標、同住、案主、家屬備註）跟著自己搬家。少了這一步，
     在最前面插一個人就會讓後面每個人的已歿標記與備註各自跟錯人。 */
  const onGen2Change = (val, caret) => {
    const gs = parseGenders(val);
    const newToOld = alignKids(gen2Cfg.map(c => c.gender), gs, caret);
    const nextCfg = gs.map((g, i) => {
      const from = newToOld[i];
      return from >= 0 && gen2Cfg[from]
        ? gen2Cfg[from]
        : { gender: g, partner: 'none', g3Str: '', isMulti: false };
    });
    applyGen2Cfg(nextCfg, { gen2Str: val, ...remapGen2Keys(doc, newToOld) }, newToOld);
  };

  const changePartner = (i, status) => applyGen2Cfg(gen2Cfg.map((d, j) => j === i ? { ...d, partner: status, g3Str: status === 'none' ? '' : d.g3Str, g3Multi: status === 'none' ? [] : d.g3Multi } : d));
  /* 第三代改人數時跟第二代一樣要先對位：已歿、年齡、多胞胎勾選（g3Multi）
     都是照「第幾個」存的，在前面插一個人，不搬就會跟錯人。 */
  const setG3 = (i, v, caret) => {
    const newToOld = alignKids(parseGenders(gen2Cfg[i].g3Str), parseGenders(v), caret);
    const nextCfg = gen2Cfg.map((d, j) => j === i
      ? { ...d, g3Str: v, g3Multi: newToOld.map(from => from >= 0 && !!d.g3Multi?.[from]) }
      : d);
    applyGen2Cfg(nextCfg, remapG3Keys(doc, i, newToOld));
  };
  /* 第二代某位成員是否也連到第二對父母（p2 跟著 gen2Cfg 的那一格走，
     子女清單變動時 remapGen2Keys／alignGen2 會一起搬，不會跟錯人） */
  const toggleP2 = (i) => setGen2Cfg(p => p.map((d, j) => j === i ? { ...d, p2: !d.p2 } : d));
  const toggleMulti = (i) => setGen2Cfg(p => p.map((d, j) => j === i ? { ...d, isMulti: !d.isMulti } : d));
  const toggleG3Multi = (i, k) => setGen2Cfg(p => p.map((d, j) => {
    if (j !== i) return d;
    const flags = parseGenders(d.g3Str).map((_, n) => !!d.g3Multi?.[n]);
    flags[k] = !flags[k];
    return { ...d, g3Multi: flags };
  }));

  const addText = () => {
    const id = newId('txt_');
    setTexts(prev => [...prev, { id, x: 300, y: 200, text: '文字', fontSize: 16, vertical: textDirection === 'vertical', align: 'center' }]);
  };
  /* 選取中的方塊：左 → 中 → 右 → 左…（舊存檔沒有 align，當作靠左） */
  const cycleTextAlign = (id) => setTexts(prev => prev.map(t => {
    if (t.id !== id) return t;
    const i = TEXT_ALIGNS.indexOf(textAlignOf(t));
    return { ...t, align: TEXT_ALIGNS[(i + 1) % TEXT_ALIGNS.length] };
  }));
  const deleteText = (id) => {
    setTexts(prev => prev.filter(t => t.id !== id));
    setSelectedTextId(null);
  };

  const finishEditingEco = (id, newText) => {
    if (!newText.trim()) {
      // 清空文字 → 刪除該生態圖節點及相關連線
      detachLabels(id);
      setCustomLinks(prev => prev.filter(l => l.sourceId !== id && l.targetId !== id));
      setFreeNodes(prev => prev.filter(fn => fn.id !== id));
    } else {
      setFreeNodes(prev => prev.map(fn => fn.id === id ? { ...fn, text: newText } : fn));
    }
    setEditingEcoId(null);
  };

  /* --- 自由節點操作 --- */
  const addFreeNode = (gender) => {
    const id = newId('f_');
    setFreeNodes(prev => [...prev, { id, gender, x: 500, y: 320 }]);
  };
  /** 新增獨立個體（三角、寵物）：跟 addFreeNode 一樣，點按鈕就在畫布上
   * 生出一個全新節點，不覆蓋任何既有節點——跟快捷列表「點人物套用標記」是兩回事。 */
  const addStandaloneNode = (type) => {
    const id = newId('f_');
    setFreeNodes(prev => [...prev, { id, type, x: 500, y: 320 }]);
  };
  const addEcoNode = () => {
    const id = newId('eco_');
    const hasIndex = !!indexId;
    const newNode = { id, type: 'eco', text: '資源名稱', x: hasIndex ? 650 : 100, y: hasIndex ? 100 : 100 };
    setFreeNodes(prev => [...prev, newNode]);
    if (hasIndex) {
      setCustomLinks(prev => [...prev, { id: newId('l_'), sourceId: indexId, targetId: id, type: 'eco', status: 'married', kidsStr: '', kidsCfg: [] }]);
    }
  };
  /* ===== 畫線工具（mode === 'link'） =====
   * 點第一個物件、再點第二個，兩者之間就多一條線。物件可以是人物、
   * 生態圖的圓、三角與寵物；線型沿用生態圖的慣例（粗＝強、虛＝弱、鋸齒＝壓力），
   * 之後也能在左側「擴充連線設定」改。兩個「家庭」之間的關係，作法是
   * 各放一個生態圖的圓、取名（例如「原生家庭」），再用這個工具連起來。 */
  const [linkFrom, setLinkFrom] = useState(null);
  const [linkStyle, setLinkStyle] = useState('solid');
  useEffect(() => { if (mode !== 'link') setLinkFrom(null); }, [mode]);
  const pickLinkNode = (id) => {
    if (!linkFrom) { setLinkFrom(id); return; }
    if (linkFrom === id) { setLinkFrom(null); return; }
    const exists = customLinks.some(l => (l.sourceId === linkFrom && l.targetId === id) || (l.sourceId === id && l.targetId === linkFrom));
    if (!exists) {
      const typeOf = (nid) => freeNodes.find(fn => fn.id === nid)?.type;
      const kinds = [typeOf(linkFrom), typeOf(id)];
      const type = kinds.includes('eco') ? 'eco' : kinds.some(k => STANDALONE_TYPES.includes(k)) ? 'annotation' : 'line';
      setCustomLinks(prev => [...prev, { id: newId('l_'), sourceId: linkFrom, targetId: id, type, lineStyle: linkStyle, status: 'married', kidsStr: '', kidsCfg: [] }]);
    }
    setLinkFrom(null);
  };
  const updateCustomLink = (linkId, field, val) => {
    setCustomLinks(prev => prev.map(l => l.id === linkId ? { ...l, [field]: val } : l));
  };
  const deleteCustomLink = (linkId) => {
    setCustomLinks(prev => prev.filter(l => l.id !== linkId));
    // 這條婚姻線底下掛的子女一起放開（人留著，只是不再連到這對父母）
    setChildLinks(prev => dropChildLinks(prev, { lineId: linkId }));
  };

  /* --- 掛在婚姻線底下的子女（見 utils/childLinks.js） --- */
  const childLinks = doc.childLinks,          setChildLinks = setField('childLinks');
  /** 自由擴充的成員被刪掉時：連在他身上的標籤解開、親子關係清掉。 */
  const forgetFreeNode = (id) => {
    detachLabels(id);
    // 他自己被掛在誰底下、或有誰以他為單親掛著，都一起清掉
    setChildLinks(prev => dropChildLinks(prev, { childId: id, parentId: id }));
  };
  /** 可以掛到婚姻線底下當子女的：人物與三角（懷孕／流產／死產）。寵物、生態圖不行。 */
  const canBeChild = (fn) => !!fn && fn.type !== 'eco' && fn.type !== 'pet';

  /* 排版本身在 utils/familyLayout.js（個案紀錄也用同一份推算稱謂）。
     freeNodes／positions 用 ref 讀：拖曳時每一格都在變，列進相依會讓整份
     排版在拖曳中不停重算；它們只影響擴充子代的起始位置。 */
  const { nodes, lines } = useMemo(() => buildFamily({
    gen2Cfg, g1Status, customLinks, mainFamily, childLinks: doc.childLinks,
    positions: positionsRef.current, freeNodes: freeNodesRef.current,
    parents2On, parents2Type, parents2Status,
  }), [gen2Cfg, g1Status, customLinks, mainFamily, doc.childLinks, parents2On, parents2Type, parents2Status]);


  const pos = useCallback((id) => {
    if (positions[id]) return positions[id];
    const n = nodes.find(v => v.id === id);
    if (n) return { x: n.dx, y: n.dy };
    const fn = freeNodes.find(v => v.id === id);
    if (fn) return { x: fn.x, y: fn.y };
    return { x: 0, y: 0 };
  }, [positions, nodes, freeNodes]);
  /* ===== 文字方塊的吸附 =====
   * 可以吸的對象：人物（主家系、擴充子代、自由擴充的男女）與獨立個體（三角、
   * 寵物）。生態圖不算——它自己的橢圓裡就寫著名稱。 */
  const snapTargets = useMemo(() => [
    ...nodes.map(n => ({ id: n.id, ...pos(n.id) })),
    ...freeNodes.filter(fn => fn.type !== 'eco').map(fn => ({ id: fn.id, x: fn.x, y: fn.y })),
  ], [nodes, freeNodes, pos]);
  const targetPos = useCallback((id) => snapTargets.find(c => c.id === id) || null, [snapTargets]);
  /** 畫面上實際的文字方塊：綁在節點上的，位置跟著節點算。 */
  const resolvedTexts = useMemo(
    () => texts.map(t => resolveText(t, targetPos, R)),
    [texts, targetPos]
  );
  /** 刪除節點前先把綁在它身上的標籤解開，標籤留在原地。 */
  const detachLabels = (nodeId) => setTexts(prev => detachTextsFrom(prev, nodeId, targetPos, R));

  const duplicateSelectedText = (id) => {
    const src = texts.find(t => t.id === id);
    const shown = resolvedTexts.find(t => t.id === id);
    if (!src || !shown) return;
    const copy = duplicateText(src, shown, newId('txt_'));
    setTexts(prev => [...prev, copy]);
    setSelectedTextId(copy.id);
  };

  const svgPt = useCallback((e) => { const p = svgRef.current.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svgRef.current.getScreenCTM().inverse()); }, []);

  /* =========================================================================
   * 積木工具箱的拖曳貼附
   *
   * 與畫布上既有的「拖曳碰撞即連線」刻意分開處理：
   *   - 途中經過的節點只會高亮，不會被貼上
   *   - 只有「放開」那一刻的座標算數，命中誰就貼給誰
   *   - 放開在空白處＝取消，什麼都不做
   * 貼附本身是切換：對已經有該標記的人再拖一次就是取消。
   * ======================================================================= */
  const [symbolDrag, setSymbolDrag] = useState(null);   // { key, x, y, hoverId }

  const allNodeIds = useMemo(
    () => [
      ...nodes.map(n => n.id),
      ...freeNodes.filter(f => f.type !== 'eco' && !STANDALONE_TYPES.includes(f.type)).map(f => f.id),
    ],
    [nodes, freeNodes]
  );

  /** 找出座標命中的節點；沒命中回傳 null */
  const hitTestNode = useCallback((pt) => {
    for (const id of allNodeIds) {
      const p = pos(id);
      if (Math.abs(pt.x - p.x) <= R + 4 && Math.abs(pt.y - p.y) <= R + 4) return id;
    }
    return null;
  }, [allNodeIds, pos]);

  /* 供關係品質符號拖曳命中判斷用的婚姻線清單：主線（父母／案主與配偶）
   * 加上擴充關係裡「非生態圖、非獨立個體註記」的配偶線。 */
  const marriageLineSegs = useMemo(() => {
    const segs = lines
      .filter(ln => ln.type === 'marry')
      .map(ln => ({ id: ln.id, a: ln.a, b: ln.b }));
    customLinks.forEach(lnk => {
      if (lnk.type === 'eco' || lnk.type === 'annotation') return;
      segs.push({ id: lnk.id, a: lnk.sourceId, b: lnk.targetId });
    });
    return segs;
  }, [lines, customLinks]);

  /** 找出座標命中的婚姻線；沒命中回傳 null。 */
  const hitTestLine = useCallback((pt, excludeNodeId = null) => {
    let best = null, bestDist = 14; // 14px 內才算命中，太寬會誤觸到旁邊的線
    for (const seg of marriageLineSegs) {
      // 拖著夫妻其中一人時，不該命中他自己的婚姻線
      if (excludeNodeId && (seg.a === excludeNodeId || seg.b === excludeNodeId)) continue;
      // 用實際畫出來的那一段判定：下緣式的線在符號下方，拿中心連線判定會差一截
      const [x1, y1, x2, y2] = marriageGeom(pos(seg.a), pos(seg.b), lineStyle).hit;
      const d = distToSegment(pt.x, pt.y, x1, y1, x2, y2);
      if (d < bestDist) { bestDist = d; best = seg.id; }
    }
    return best;
  }, [marriageLineSegs, pos, lineStyle]);

  const startSymbolDrag = useCallback((e, key) => {
    e.preventDefault();
    e.stopPropagation();
    setSymbolDrag({ key, x: e.clientX, y: e.clientY, hoverId: null });
  }, []);

  /** 記錄用過一次某個符號，快捷列表依這個次數排序。拖曳與點擊套用共用。 */
  const recordUse = useCallback((key) => setUsage(bumpUsage(key)), []);

  useEffect(() => {
    if (!symbolDrag) return;
    const kind = SYMBOL_MAP[symbolDrag.key]?.kind;

    const svgPointFor = (ev) => {
      if (!svgRef.current) return null;
      const p = svgRef.current.createSVGPoint();
      p.x = ev.clientX; p.y = ev.clientY;
      const ctm = svgRef.current.getScreenCTM();
      return ctm ? p.matrixTransform(ctm.inverse()) : null;
    };

    const onMove = (ev) => {
      // 拖曳中只更新游標位置與高亮目標，不做任何資料異動
      const svgP = svgPointFor(ev);
      let hoverId = null, hoverLineId = null;
      if (svgP) {
        if (kind === 'relLine') hoverLineId = hitTestLine(svgP);
        else if (kind !== 'standalone') hoverId = hitTestNode(svgP);
      }
      setSymbolDrag(d => (d ? { ...d, x: ev.clientX, y: ev.clientY, hoverId, hoverLineId } : d));
    };

    const onUp = (ev) => {
      const { key } = symbolDrag;
      const svgP = svgPointFor(ev);
      setSymbolDrag(null);
      if (!svgP) return;

      if (kind === 'relLine') {
        const lineId = hitTestLine(svgP);
        if (!lineId) return;                         // 放開在空白處：取消
        toggleLineAttr(lineId, key);
        recordUse(key);
        return;
      }

      if (kind === 'standalone') {
        if (hitTestNode(svgP)) return;                // 放開在既有人物節點上：不做事
        setFreeNodes(prev => [...prev, { id: newId('f_'), type: key, x: svgP.x, y: svgP.y }]);
        recordUse(key);
        return;
      }

      const targetId = hitTestNode(svgP);
      if (!targetId) return;                         // 放開在空白處：取消
      toggleNodeAttr(targetId, key);
      recordUse(key);
    };

    const onKey = (ev) => { if (ev.key === 'Escape') setSymbolDrag(null); };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
    };
  }, [symbolDrag, hitTestNode, hitTestLine, toggleNodeAttr, toggleLineAttr, setFreeNodes, recordUse]);

  const onDown = useCallback((e, id) => {
    e.stopPropagation(); nodeDragMoved.current = false; const sp = svgPt(e); const p = pos(id);
    const isFree = freeNodes.some(fn => fn.id === id);
    // start：拖曳起點。掛到婚姻線底下當子女之後，人會放回這裡（見 onUp）
    setDrag({ id, ox: sp.x - p.x, oy: sp.y - p.y, isFree, start: { x: p.x, y: p.y } });
  }, [svgPt, pos, freeNodes]);

  const onTextDown = useCallback((e, id) => {
    e.stopPropagation(); textDragMoved.current = false; const sp = svgPt(e); const found = resolvedTexts.find(v => v.id === id);
    if (!found) return;
    const c = textCenter(found, found.vertical);
    // 記的是「游標到方塊中心」的距離，理由見 utils/textBox.js 的 snapWhileDragging
    setTextDrag({ id, ox: sp.x - c.x, oy: sp.y - c.y, sx: sp.x, sy: sp.y });
  }, [svgPt, resolvedTexts]);

  const onTextClick = useCallback((e, id) => { e.stopPropagation(); if (textDragMoved.current) return; setSelectedTextId(id); }, []);
  const onTextDoubleClick = useCallback((e, id) => {
    e.stopPropagation(); setEditingTextId(id);
  }, []);

  const onResizeDown = useCallback((e, id) => {
    e.stopPropagation(); const sp = svgPt(e); const found = texts.find(v => v.id === id);
    if (found) setTextResize({ id, startY: sp.y, startSize: found.fontSize });
  }, [svgPt, texts]);

  /* 拖曳時的對齊參考線（純顯示，不進文件）：
     { x, y, center } — center 為 true 代表吸在「中線」上（父母對子女中央等） */
  const [snapGuide, setSnapGuide] = useState(null);
  /* 拖著自由擴充的人（或三角）時，可以放的子女區：每對夫妻的婚姻線中點下方，
     以及每位「沒有任何婚姻連線」的人正下方（單親）。已經有伴侶的人只出現
     夫妻共同的那一格——兩格並排會擠在一起，也很少需要。 */
  const childZones = useMemo(() => {
    if (!drag) return [];
    /* 自由擴充的人要先是人形；主家系的人（含已經有父母的第二、三代）都能放——
       放進去是「另一對父母」，原本那條親子線照舊，例如母親第二段關係生的孩子。
       他自己的親生父母那一格不給（見下面的 ownParentKeys）。 */
    if (drag.isFree && !canBeChild(freeNodes.find(fn => fn.id === drag.id))) return [];
    // 表格決定的原生父母（不含放進子女區才掛上去的）：這一格不必再給
    const ownParentKeys = new Set();
    lines.forEach(ln => {
      if (ln.type !== 'pc' || ln.isExt || !ln.kids.includes(drag.id)) return;
      if (ln.pa === ln.pb) { ownParentKeys.add(`p:${ln.pa}`); return; }
      marriageLineSegs.forEach(sg => {
        if ((sg.a === ln.pa && sg.b === ln.pb) || (sg.a === ln.pb && sg.b === ln.pa)) ownParentKeys.add(`l:${sg.id}`);
      });
    });
    const married = new Set(marriageLineSegs.flatMap(sg => [sg.a, sg.b]));
    const singles = allNodeIds.filter(id => !married.has(id));
    return dropZones({
      draggedId: drag.id, couples: marriageLineSegs, singles, posOf: pos, radius: R,
      blocked: descendantsOf(lines, drag.id),
      skipKeys: ownParentKeys,
      barYOf: (c) => marriageGeom(pos(c.a), pos(c.b), lineStyle).barY,
    });
    // 只在開始拖的那一刻算一次：拖曳中別人不會動，被拖的人自己不在清單裡
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.id, drag?.isFree]);

  /** 拖成員時，游標目前落在哪個「子女放置區」（放開就成為子女），純顯示。 */
  const [childZoneKey, setChildZoneKey] = useState(null);

  const onMove = useCallback((e) => {
    const sp = svgPt(e);
    /* 底圖定位：搬動只改 x/y，拉角落則以對角為錨點等比縮放。
       兩者都夾在 0 以上 —— <svg> 沒有負座標區，拖到框外的部分會直接看不見。 */
    if (bgDrag && bgImage) {
      if (bgDrag.kind === 'move') {
        setBgImage(p => p ? {
          ...p,
          x: Math.max(0, Math.round(sp.x - bgDrag.ox)),
          y: Math.max(0, Math.round(sp.y - bgDrag.oy)),
        } : p);
      } else {
        const s = clampScale(Math.max(
          Math.abs(sp.x - bgDrag.ax) / bgImage.w,
          Math.abs(sp.y - bgDrag.ay) / bgImage.h,
        ));
        setBgImage(p => p ? {
          ...p, scale: s,
          x: Math.max(0, Math.round(bgDrag.sx > 0 ? bgDrag.ax : bgDrag.ax - p.w * s)),
          y: Math.max(0, Math.round(bgDrag.sy > 0 ? bgDrag.ay : bgDrag.ay - p.h * s)),
        } : p);
      }
      return;
    }
    if (bgAdjust) setBgCursor({ x: sp.x, y: sp.y });
    if (draftPoly.length > 0) setMousePos({ x: sp.x, y: sp.y });
    if (dragVertex) { setPolygons(p => p.map(pg => pg.id !== dragVertex.polyId ? pg : { ...pg, pts: pg.pts.map((pt, i) => i === dragVertex.index ? { x: sp.x - dragVertex.ox, y: sp.y - dragVertex.oy } : pt) })); return; }
    if (textResize) { setTexts(p => p.map(t => t.id === textResize.id ? { ...t, fontSize: Math.max(10, Math.min(72, Math.round(textResize.startSize + (sp.y - textResize.startY) * 0.3))) } : t)); return; }
    if (textDrag) {
      /* 抖動不算拖：單擊選取時手難免晃一兩個像素，不擋掉的話吸好的標籤
         會在「點一下」的時候被重新判斷吸附，甚至被拉開。 */
      if (!textDragMoved.current && Math.hypot(sp.x - textDrag.sx, sp.y - textDrag.sy) < 3) return;
      textDragMoved.current = true;
      const center = { x: sp.x - textDrag.ox, y: sp.y - textDrag.oy };
      setTexts(p => p.map(t => {
        if (t.id !== textDrag.id) return t;
        // 按住 Shift 拖曳＝不吸附，想把標籤放在節點旁邊但不綁定時用
        const anchor = e.shiftKey ? null : snapWhileDragging(t, center, snapTargets, R);
        if (!anchor) { const { anchor: _drop, ...rest } = t; return { ...rest, ...xyForCenter(t, !!t.vertical, center) }; }
        /* 吸附時也把算好的位置寫進 x / y：節點日後消失（被刪、主家系關掉）時，
           標籤就停在這裡，而不是跳回很久以前的位置。 */
        return { ...t, anchor, ...anchoredXY(t, targetPos(anchor.id), anchor.side, R) };
      }));
      return;
    }
    if (!drag) return;
    /* 抖動不算拖（跟上面文字方塊同理）：手指點一下常會晃幾個像素，算成拖曳的話
       這個人的座標就被寫死、不再自動排版，那次點擊也會被吃掉。 */
    if (!nodeDragMoved.current) {
      const slack = e.pointerType === 'touch' ? 8 : 3;
      if (Math.hypot(sp.x - drag.ox - drag.start.x, sp.y - drag.oy - drag.start.y) < slack) return;
    }
    nodeDragMoved.current = true;

    // 收集畫面上「所有」節點的最新座標，作為全域磁吸的對象
    const allSnaps = [];
    nodes.forEach(n => {
      if (n.id !== drag.id) {
        const p = positionsRef.current[n.id] || { x: n.dx, y: n.dy };
        allSnaps.push(p);
      }
    });
    freeNodesRef.current.forEach(fn => {
      if (fn.id !== drag.id) {
        allSnaps.push({ x: fn.x, y: fn.y });
      }
    });

    /* --- 中線磁吸 ---
     * 一般的 12px 磁吸只能對齊「別人身上」，對不到兩人之間的中心點，所以
     * 父母要擺在整排子女正中央時只能用目測。這裡替正在拖的人算出它該對齊的
     * 中線：拖父母 → 讓夫妻中點落在子女整排的中央；拖子女 → 對齊父母中點。 */
    const at = (id) => {
      const p = positionsRef.current[id];
      if (p) return p;
      const n = nodes.find(v => v.id === id);
      if (n) return { x: n.dx, y: n.dy };
      const fn = freeNodesRef.current.find(v => v.id === id);
      return fn ? { x: fn.x, y: fn.y } : null;
    };
    const centerSnaps = [];   // { nodeX: 節點要落在哪, guideX: 參考線畫在哪 }
    lines.forEach(ln => {
      if (ln.type !== 'pc' || !ln.kids || ln.kids.length === 0) return;
      const kidPts = ln.kids.map(at).filter(Boolean);
      if (kidPts.length === 0) return;
      const kidXs = kidPts.map(p => p.x);
      const kidsMid = (Math.min(...kidXs) + Math.max(...kidXs)) / 2;
      if (ln.pa === drag.id || ln.pb === drag.id) {
        const other = at(ln.pa === drag.id ? ln.pb : ln.pa);
        if (other) centerSnaps.push({ nodeX: 2 * kidsMid - other.x, guideX: kidsMid });
      }
      if (ln.kids.includes(drag.id)) {
        const pa = at(ln.pa), pb = at(ln.pb);
        if (pa && pb) { const mid = (pa.x + pb.x) / 2; centerSnaps.push({ nodeX: mid, guideX: mid }); }
      }
    });

    // 中線優先（14px），沒吸到才回到一般的 12px 對齊
    const snapX = (val) => {
      for (const cs of centerSnaps) if (Math.abs(val - cs.nodeX) < 14) return { v: cs.nodeX, guide: cs.guideX, center: true };
      for (const p of allSnaps) if (Math.abs(val - p.x) < 12) return { v: p.x, guide: p.x, center: false };
      return { v: val, guide: null, center: false };
    };
    const snapY = (val) => {
      for (const p of allSnaps) if (Math.abs(val - p.y) < 12) return { v: p.y, guide: p.y };
      return { v: val, guide: null };
    };
    const showGuide = (sx, sy) => setSnapGuide(
      sx.guide == null && sy.guide == null ? null : { x: sx.guide, y: sy.guide, center: sx.center }
    );

    if (drag.isFree) {
      let newX = sp.x - drag.ox, newY = sp.y - drag.oy;
      
      // 1. 擴充關係優先：25px 強力磁吸伴侶
      const connIds = customLinks
        .filter(l => l.sourceId === drag.id || l.targetId === drag.id)
        .map(l => l.sourceId === drag.id ? l.targetId : l.sourceId);
      
      let matchedPartner = false;
      for (const cid of connIds) {
        const fromPos = positionsRef.current[cid];
        const connY = fromPos?.y
          ?? freeNodesRef.current.find(fn => fn.id === cid)?.y
          ?? nodes.find(n => n.id === cid)?.dy;
        if (connY != null && Math.abs(newY - connY) < 25) { 
          newY = connY; 
          matchedPartner = true;
          break; 
        }
      }

      // 2. 沒吸到伴侶時，啟動中線磁吸 + 12px 全域磁吸 (對齊網格上其他人)
      const sx = snapX(newX);
      const sy = matchedPartner ? { v: newY, guide: null } : snapY(newY);
      newX = sx.v; newY = sy.v;
      showGuide(sx, sy);
      setFreeNodes(prev => prev.map(fn => fn.id === drag.id ? { ...fn, x: newX, y: newY } : fn));
      // 經過子女放置區時高亮：放開就會變成那對夫妻（或那位單親）的子女
      const z = childZones.length ? hitZone(childZones, { x: newX, y: newY }) : null;
      setChildZoneKey(z ? z.key : null);
    } else {
      // 原生節點：中線磁吸 + 12px 全域磁吸
      const sx = snapX(sp.x - drag.ox), sy = snapY(sp.y - drag.oy);
      showGuide(sx, sy);
      setPositions(prev => ({ ...prev, [drag.id]: { x: sx.v, y: sy.v } }));
      const z = childZones.length ? hitZone(childZones, { x: sx.v, y: sy.v }) : null;
      setChildZoneKey(z ? z.key : null);
    }
  }, [drag, textDrag, textResize, dragVertex, draftPoly, svgPt, setFreeNodes, customLinks, nodes, lines,
      bgDrag, bgImage, setBgImage, bgAdjust, snapTargets, targetPos, childZones]);

  const onUp = useCallback(() => {
    /* 放進子女放置區：成為那對夫妻（或單親）的子女。比「疊到人身上＝結婚」
       優先判斷——放置區就在人的正下方，距離一定落在結婚的判定範圍內。 */
    const draggedFree = drag?.isFree ? freeNodes.find(fn => fn.id === drag.id) : null;
    const dropAt = drag && childZones.length ? pos(drag.id) : null;
    const zone = dropAt ? hitZone(childZones, dropAt) : null;
    if (zone) {
      let barY, pair;
      if (zone.target.parentId) {
        const pp = pos(zone.target.parentId);
        barY = pp.y; pair = [zone.target.parentId, zone.target.parentId];
      } else {
        const seg = marriageLineSegs.find(sg => sg.id === zone.target.lineId);
        barY = marriageGeom(pos(seg.a), pos(seg.b), lineStyle).barY; pair = [seg.a, seg.b];
      }
      const sibs = lines.find(ln => ln.type === 'pc'
        && ((ln.pa === pair[0] && ln.pb === pair[1]) || (ln.pa === pair[1] && ln.pb === pair[0])));
      const siblingYs = (sibs?.kids || []).filter(k => k !== drag.id).map(k => pos(k).y);
      const rest = childRestPos({ start: drag.start, dropX: dropAt.x, barY, siblingYs, radius: R });
      // 親子關係與位置寫成同一筆歷史：Ctrl+Z 一步回到拖曳之前
      patchDoc({
        childLinks: setChildLink(childLinks, drag.id, zone.target, newId('ch_')),
        ...(draggedFree
          ? { freeNodes: freeNodes.map(fn => fn.id === drag.id ? { ...fn, ...rest } : fn) }
          : { positions: { ...positions, [drag.id]: rest } }),
      });
    } else if (drag && drag.isFree) {
      const draggedNode = draggedFree;
      if (draggedNode) {
        const dp = { x: draggedNode.x, y: draggedNode.y };
        /* 真的疊在一起才連線：兩個符號的外框有重疊才算（原本是中心距離 60
           以內，差不多一個半符號寬，擺得近一點就被誤連）。生態圖是扁長的
           橢圓，外框用它自己的寬高。 */
        const extent = (fn) => (fn?.type === 'eco' ? { w: ecoRx(fn.text), h: ECO_RY } : { w: R, h: R });
        const me = extent(draggedNode);
        const touches = (p, other) =>
          Math.abs(dp.x - p.x) < me.w + other.w && Math.abs(dp.y - p.y) < me.h + other.h;
        let closestId = null, closestDist = Infinity;
        const consider = (id, p, other) => {
          if (!touches(p, other)) return;
          const dist = Math.hypot(dp.x - p.x, dp.y - p.y);
          if (dist < closestDist) { closestDist = dist; closestId = id; }
        };
        nodes.forEach(nd => consider(nd.id, pos(nd.id), extent(null)));
        freeNodes.forEach(fn => { if (fn.id !== drag.id) consider(fn.id, fn, extent(fn)); });
        if (closestId) {
          const alreadyLinked = customLinks.some(l => (l.sourceId === drag.id && l.targetId === closestId) || (l.sourceId === closestId && l.targetId === drag.id));
          if (!alreadyLinked) {
            const draggedIsEco = draggedNode.type === 'eco';
            const draggedIsAnnotation = STANDALONE_TYPES.includes(draggedNode.type);
            const newLinkType = draggedIsEco ? 'eco' : draggedIsAnnotation ? 'annotation' : undefined;
            setCustomLinks(prev => [...prev, { id: newId('l_'), sourceId: closestId, targetId: drag.id, ...(newLinkType ? { type: newLinkType } : {}), status: 'married', kidsStr: '', kidsCfg: [] }]);
            // 把新放的符號推開，免得疊在對方身上
            const tp = pos(closestId);
            if (newLinkType) {
              // 生態圖、三角、寵物：沿著放開的方向推開
              const angle = Math.atan2(dp.y - tp.y, dp.x - tp.x);
              const pushDist = 70;
              setFreeNodes(prev => prev.map(fn => fn.id === drag.id ? { ...fn, x: tp.x + Math.cos(angle) * pushDist, y: tp.y + Math.sin(angle) * pushDist } : fn));
            } else {
              /* 伴侶：排在對方同一排，避開原配偶與孫輩（見 utils/partnerPlacement.js） */
              const obstacles = [
                ...nodes.filter(n => n.id !== closestId).map(n => pos(n.id)),
                ...freeNodes.filter(fn => fn.id !== drag.id && fn.id !== closestId).map(fn => ({ x: fn.x, y: fn.y })),
              ];
              const at = placePartner({ target: tp, dropX: dp.x, obstacles, size: SZ });
              setFreeNodes(prev => prev.map(fn => fn.id === drag.id ? { ...fn, ...at } : fn));
            }
          }
        }
      }
    }
    setDragVertex(null); setDrag(null); setTextDrag(null); setTextResize(null); setSnapGuide(null);
    setBgDrag(null); setChildZoneKey(null);
  }, [drag, freeNodes, nodes, pos, customLinks, setCustomLinks, setFreeNodes,
      childZones, marriageLineSegs, lines, lineStyle, childLinks, patchDoc, positions]);

  const onClick = (e, id) => {
    e.stopPropagation();
    // 放手前如果真的拖動過，這是一次拖曳的收尾，不是要標記這個節點
    if (nodeDragMoved.current) { nodeDragMoved.current = false; return; }
    if (mode === 'link') { pickLinkNode(id); return; }
    if (mode === 'index') { setIndexId(p => p === id ? null : id); return; }
    if (mode === 'cohab' && cohabMode === 'auto') { setCohabMembers(p => p.includes(id) ? p.filter(m => m !== id) : [...p, id]); return; }
    if (mode === 'age') { setEditingAgeId(id); return; }
    if (mode === 'clear') { clearNodeAttrs(id); return; }
    // 快捷列表選中的符號若是「貼在人物身上」這一類，點節點即套用；
    // 關係線／獨立個體這兩類不在這裡處理（見 <svg> 的 onClick，這裡的
    // e.stopPropagation() 讓事件不會冒泡上去，剛好避免點到節點時誤觸那邊）。
    if (mode && SYMBOL_MAP[mode]?.kind === 'nodeAttr') {
      toggleNodeAttr(id, mode);
      recordUse(mode);
    }
  };

  const cohabitationBox = useMemo(() => {
    const members = nodes.filter(n => cohabMembers.includes(n.id));
    if (members.length === 0) return null;
    if (members.length === 1) { const p = pos(members[0].id); return { type: 'single', x: p.x - R - 30, y: p.y - R - 30, w: SZ + 60, h: SZ + 60 }; }
    const corners = [];
    members.forEach(n => { const p = pos(n.id); corners.push({ x: p.x - 30, y: p.y - 30 }, { x: p.x + 30, y: p.y - 30 }, { x: p.x - 30, y: p.y + 30 }, { x: p.x + 30, y: p.y + 30 }); });
    const pts = corners.sort((a, b) => a.x - b.x || a.y - b.y);
    const cross = (O, A, B) => (A.x - O.x) * (B.y - O.y) - (A.y - O.y) * (B.x - O.x);
    const lower = [], upper = [];
    for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
    lower.pop(); upper.pop();
    return { type: 'poly', points: lower.concat(upper) };
  }, [cohabMembers, nodes, pos]);

  /** 目前畫面上所有內容的最小外框（含留白），下載圖片／列印共用。計算本身在 utils/exportImage.js。 */
  const computeCropBox = useCallback(() => cropBoxOf({
    nodePts: nodes.map(n => pos(n.id)),
    freeNodes, texts: resolvedTexts, polygons, cohabitationBox, bgImage,
  }), [nodes, freeNodes, resolvedTexts, polygons, cohabitationBox, pos, bgImage]);

  /* 主按鈕：一鍵下載高解析 PNG（3 倍圖、白底）。
   * 白底而不是去背 —— 直接貼進 Word／LINE 都不會變成一片黑，去背留在進階選單。 */
  const download = useCallback((opts, suffix) => {
    const box = computeCropBox();
    if (!box) return;
    rasterizeAndDownload(svgRef.current, box, { ...opts, filename: `${exportBaseName(activeCase?.name)}${suffix}` });
  }, [computeCropBox, activeCase]);
  const downloadPNG = () => download({ transparent: false, format: 'image/png' }, '.png');
  const downloadJPG = () => download({ transparent: false, format: 'image/jpeg' }, '.jpg');
  const downloadPNGTransparent = () => download({ transparent: true, format: 'image/png' }, '-去背.png');

  const printA4 = () => {
    const box = computeCropBox();
    if (box) printSvgA4(svgRef.current, box, activeCase?.name);
  };

  /* ===== 橡皮擦：在底圖上拖曳抹除 =====
   * 一筆從 mousedown 開始、mouseup 結束，中途只更新本地暫態；
   * 放開才寫進文件，所以一筆就是一筆歷史，Ctrl+Z 會整筆消失而不是一段一段。
   *
   * 座標存的是「圖片自身的像素」而不是畫布座標：底圖之後被搬動或縮放時，
   * 擦掉的地方要跟著圖一起走，不然一移動就會在畫布上留下一片破洞。
   * 筆刷寬度同理 —— 滑鼠底下看到的圈固定是 eraseWidth 個畫布單位，
   * 寫進文件前先除以倍率換算成圖片像素。 */
  const bgLocal = useCallback((sp) => {
    const s = bgImage?.scale || 1;
    return {
      x: (sp.x - (bgImage?.x ?? BG_X)) / s,
      y: (sp.y - (bgImage?.y ?? BG_Y)) / s,
      s,
    };
  }, [bgImage]);

  const eraseStart = useCallback((e) => {
    if (!bgImage) return;
    e.stopPropagation();
    const { x, y, s } = bgLocal(svgPt(e));
    setEraseDraft({
      w: Math.max(1, Math.round(eraseWidth / s)),
      pts: [[Math.round(x), Math.round(y)]],
    });
  }, [bgImage, eraseWidth, svgPt, bgLocal]);

  const eraseMoveTo = useCallback((e) => {
    const sp = svgPt(e);
    setEraseCursor({ x: sp.x, y: sp.y });
    if (!eraseDraft) return;
    const { x, y, s } = bgLocal(sp);
    setEraseDraft(d => {
      if (!d) return d;
      const last = d.pts[d.pts.length - 1];
      // 畫布上每移動 3px 才記一點：省掉大量幾乎重疊的座標，存檔才不會膨脹
      const step = 3 / s;
      if (Math.abs(x - last[0]) < step && Math.abs(y - last[1]) < step) return d;
      return { ...d, pts: [...d.pts, [Math.round(x), Math.round(y)]] };
    });
  }, [eraseDraft, svgPt, bgLocal]);

  const eraseEnd = useCallback(() => {
    if (!eraseDraft) return;
    const stroke = { id: newId('er_'), ...eraseDraft };
    setEraseDraft(null);
    setBgErase(prev => [...prev, stroke]);
  }, [eraseDraft, setBgErase]);

  /* 主家系還是「沒人動過的預設兩個符號」——只有這種狀態才適合在匯入舊圖時
     自動收起來。已經建好一個家庭的人可能是想在掃描的生態圖旁邊接著畫，
     把他的圖藏起來會比多按一次按鈕糟糕得多。 */
  const mainFamilyPristine = useCallback(() => (
    gen2Cfg.length === 0
    && indexId === null
    && g1Status === INITIAL_DOC.g1Status
    && !parents2On
    && cohabMembers.length === 0
    && Object.keys(positions).length === 0
    && Object.keys(doc.nodeAttrs).length === 0
    && Object.keys(doc.lineAttrs).length === 0
    && Object.keys(doc.ages).length === 0
  ), [gen2Cfg, indexId, g1Status, parents2On, cohabMembers, positions, doc.nodeAttrs, doc.lineAttrs, doc.ages]);

  /* 匯入底圖：連同「要不要收起主家系」寫成同一次更新，Ctrl+Z 才是一步還原
     ——分兩次寫的話，復原一次只收回底圖，主家系還是不見的。 */
  const importBgImage = useCallback((img) => {
    patchDoc({
      bgImage: img,
      bgErase: [],                                    // 換底圖不該留上一張的擦除筆跡
      ...(mainFamily && mainFamilyPristine() ? { mainFamily: false } : {}),
    }, '__bgImport');
  }, [patchDoc, mainFamily, mainFamilyPristine]);

  /* 沒有底圖就不該還停在橡皮擦或定位模式（例如剛按了復原把底圖收回去） */
  useEffect(() => {
    if (bgImage) return;
    if (eraseMode) setEraseMode(false);
    if (bgAdjust) setBgAdjust(false);
  }, [bgImage, eraseMode, bgAdjust]);

  // 離開定位模式就把參考圈收掉，否則它會留在最後一次滑過的位置
  useEffect(() => { if (!bgAdjust) setBgCursor(null); }, [bgAdjust]);

  const eraseStrokes = eraseDraft ? [...bgErase, eraseDraft] : bgErase;

  /* ===== SVG 尺寸計算 ===== */
  const allX = nodes.map(n => positions[n.id]?.x ?? n.dx).concat(resolvedTexts.map(t => t.x + 100), freeNodes.map(fn => {
    if (fn.type === 'eco') return fn.x + ecoRx(fn.text);
    return fn.x + 100;
  }));
  const allY = nodes.map(n => positions[n.id]?.y ?? n.dy).concat(resolvedTexts.map(t => t.y + 100), freeNodes.map(fn => fn.y + 100));
  const bgBox = bgImageBox(bgImage);
  const svgW = Math.max(800, (allX.length ? Math.max(...allX) : 0) + 160, bgBox ? bgBox.x + bgBox.w + 60 : 0);
  const svgH = Math.max(520, (allY.length ? Math.max(...allY) : 0) + 80, bgBox ? bgBox.y + bgBox.h + 60 : 0);

  /* ===== 介面渲染 ===== */
  return (
    <div className="app-layout">
      {/* 左側面板 */}
      <div className="panel">
        <div className="panel-header">
          <div className="panel-header-left">
            <h2>資料輸入面板</h2>
          </div>
          <div className="panel-header-actions">
            {/* 一鍵速下載：點按鈕本體直接存高解析 PNG，其他格式收在箭頭底下 */}
            <div className="export-menu split-btn" ref={exportMenuRef}>
              <button className="btn-action btn-primary" onClick={downloadPNG}
                      title="直接下載高解析 PNG（3 倍圖、白底）">⬇ 下載</button>
              <button className="btn-action btn-primary split-caret"
                      onClick={() => setExportOpen(o => !o)}
                      aria-expanded={exportOpen} aria-haspopup="true"
                      title="其他格式與列印" aria-label="其他下載與列印選項">▼</button>
              {exportOpen && (
                <ul className="export-menu-list">
                  <li><button onClick={() => { downloadJPG(); setExportOpen(false); }}>🖼️ JPG 圖片</button></li>
                  <li><button onClick={() => { downloadPNGTransparent(); setExportOpen(false); }}>🪄 PNG（透明背景）</button></li>
                  <li><button onClick={() => { printA4(); setExportOpen(false); }}>🖨️ 列印／存成 PDF（A4）</button></li>
                </ul>
              )}
            </div>
            {/* 重置走 patchDoc，整批算一筆歷史，所以誤按可以用復原救回來。
                連個案紀錄的填寫內容一起清掉：這兩頁是同一份個案的兩種呈現，
                只清畫布會讓下一位個案沿用到上一位的身分別與家屬備註。 */}
            <button className="btn-action btn-danger" onClick={async () => {
              if (!(await confirmDialog({ title: '確定重置？', message: '家系圖與個案紀錄都會清空，可按畫布左上角的復原鈕（或 Ctrl+Z）還原。', confirmText: '重置', danger: true }))) return;
              patchDoc({
                gen2Str: '', gen2Cfg: [], indexId: null, cohabMembers: [], nodeAttrs: {}, lineAttrs: {},
                parents2On: false,
                parents2Type: INITIAL_DOC.parents2Type, parents2Status: INITIAL_DOC.parents2Status,
                cohabSolid: false, polygons: [], texts: [], ages: {},
                freeNodes: [], customLinks: [], childLinks: [], positions: {}, ipStyle: 'filled',
                bgImage: null, bgErase: [], mainFamily: true,
                subjInfo: INITIAL_DOC.subjInfo, famExtras: {}, recordEdit: '',
                /* lineStyle／lineWidth 刻意不重置：那是使用者的畫法偏好，
                   不是這一份個案的資料，清掉只會讓他每開一份新案件重設一次。 */
              }, '__reset');
            }}>重置</button>
          </div>
        </div>

        <div className="quick-tool-panel">
          <div className="quick-tool-header">
            <span className="quick-tool-title">快捷列表</span>
            <InfoTip text="點按鈕進入模式，再點畫布上的目標套用；年齡模式下點人物可直接輸入。下面的符號列可以拖到人物／婚姻線上放開，或先選取再點目標。要移除標記，把同一個符號再套一次就是取消。" />
            {/* 清除模式（mode === 'clear'）的邏輯完整保留在 onClick 分支與
                clearNodeAttrs／clearLineAttr 裡，只是目前不給入口——擴充個體本來
                就能雙擊刪除，原生節點的標記用「同一個符號再套一次」也能取消。
                要放回來就在這裡加一顆按鈕，並在快捷鍵那段補一行
                （Q／W／E 已被案主／同住／年齡用掉，得另挑一個鍵）。 */}
          </div>

          {/* 快捷鍵小抄。按鈕上不再帶「[Q]」這種標示（三顆要並排在 276px 的
              面板裡，帶標示會擠成兩行），改用這排淡灰小字補回來。自成一行而
              不是塞在標題列右邊：這串量起來 255px，標題列扣掉標題與 ⓘ 只剩
              195px，硬塞會撐破面板。 */}
          <div className="quick-key-legend">
            {[['Q', '案主'], ['W', '同住'], ['E', '年齡'], ['A', '啟用符號列'], ['S/D', '切換符號']].map(([k, label]) => (
              <span key={k}>[{k}]{label}</span>
            ))}
          </div>

          <div className="quick-tool-rows">
            {/* 案主／同住／年齡三個畫布模式，快捷鍵 Q／W／E，跟下面符號列的
                A/S/D 是各自獨立的開關。三顆必須排在同一行——面板內容寬只有
                276px，按鈕上若再帶「[Q]」這種快捷鍵標示，三組量起來要 343px，
                光收內距最多降到 290px 還是會擠成兩行。所以標示改放 title
                （滑過就看得到），ⓘ 與說明書也都列著。 */}
            <div className="quick-tool-row-group">
              <div className="quick-tool-row">
                <button className={`quick-tool-btn tone-blue ${mode === 'index' ? 'active' : ''}`}
                        onClick={() => setMode(mode === 'index' ? null : 'index')}
                        title="案主 [Q]：進入模式後點畫布上的人物指定案主">
                  案主
                </button>
                <span className="status-badge" data-status={ipStyle}
                      onClick={() => setIpStyle(ipStyle === 'filled' ? 'double' : 'filled')}
                      ref={el => wheelRef(el, ['filled', 'double'], ipStyle, setIpStyle)}>
                  {ipStyle === 'filled' ? '填滿' : '雙線'}
                </span>
              </div>

              <div className="quick-tool-row">
                <button className={`quick-tool-btn tone-amber ${mode === 'cohab' ? 'active' : ''}`}
                        onClick={() => setMode(mode === 'cohab' ? null : 'cohab')}
                        title="同住 [W]：進入模式後圈出同住範圍">
                  同住
                </button>
                <span className="status-badge" data-status={cohabMode}
                      onClick={() => setCohabMode(cohabMode === 'auto' ? 'poly' : 'auto')}
                      ref={el => wheelRef(el, ['auto', 'poly'], cohabMode, setCohabMode)}>
                  {cohabMode === 'auto' ? '自動' : '點繪'}
                </span>
                <span className="status-badge" data-status={cohabSolid ? 'solid' : 'dashed'}
                      onClick={() => setCohabSolid(!cohabSolid)}
                      ref={el => wheelRef(el, [false, true], cohabSolid, setCohabSolid)}>
                  {cohabSolid ? '實線' : '虛線'}
                </span>
              </div>

              {/* 年齡沒有狀態標籤：填過的年齡一律畫在節點上，沒有「隱藏」這個
                  狀態，按鈕亮起來只代表「現在點人物是輸入年齡」。原本那顆顯示
                  開關會讓下載的 PNG 跟著少掉年齡（匯出是直接序列化當下的 SVG），
                  拿掉之後就不會有那個陷阱。 */}
              <div className="quick-tool-row">
                <button className={`quick-tool-btn tone-teal ${mode === 'age' ? 'active' : ''}`}
                        onClick={() => setMode(m => m === 'age' ? null : 'age')}
                        title="年齡 [E]：進入模式後點人物直接輸入年齡">
                  年齡
                </button>
              </div>
            </div>
          </div>

          {/* === 快捷標記（死亡／身障／慢性病／正向親密／衝突／關係惡化） ===
              拖曳到人物／婚姻線上放開即套用；或按 A 進入選取、S／D 左右切換，
              選中後直接點畫布上的目標套用。點圖示本身也可以直接選中它。
              已套用的標記再套一次（拖曳或點選後點同一個目標）即取消——見
              toggleNodeAttr／toggleLineAttr。只用原生 title 顯示短名稱，
              不再用長文字懸浮框。 */}
          <div className="quick-mark-row">
            {QUICK_SYMBOLS.map(s => (
              <button
                key={s.key}
                className={`quick-mark-chip ${mode === s.key ? 'active' : ''} ${symbolDrag?.key === s.key ? 'dragging' : ''}`}
                title={s.label}
                aria-label={s.label}
                aria-pressed={mode === s.key}
                onPointerDown={e => startSymbolDrag(e, s.key)}
                onClick={(e) => {
                  e.stopPropagation();
                  const idx = QUICK_KEYS.indexOf(s.key);
                  setQuickIdx(idx);
                  setMode(m => m === s.key ? null : s.key);
                }}
              >
                <SymbolPreview symbol={s} size={26} />
              </button>
            ))}
          </div>
        </div>

        {/* 舊圖修補模式：主家系整組不畫，這三張卡就沒有意義了，收成一行說明。
            資料沒有被清掉，切回來整組都在，所以講「已停用」而不是「已清除」。 */}
        {!mainFamily && (
          <div className="section main-family-off">
            <div className="section-title-row">
              <label>主家系已停用</label>
              <InfoTip text="舊圖修補模式下不畫自動排版的主家系（第一代、第二代、第三代與它們的線），畫布上只留舊圖、自由擴充區的個體與文字方塊。原本填的資料都還在，切回來就整組回來。" />
              <button className="btn-soft tone-dust btn-soft-xs" style={{ marginLeft: 'auto' }}
                      onClick={() => setMainFamily(true)}>切回主家系</button>
            </div>
            <div className="hint" style={{ marginTop: 0 }}>
              舊圖上的人物請用下方「🧩 自由擴充區」一個一個加，位置才不會被自動排版拉走。
            </div>
          </div>
        )}

        {/* 第一代與第二代是同一條主線上的兩張卡，標題列結構刻意寫成一樣的
            （section-title-row + label + ⓘ），字級與顏色才不會各走各的 */}
        {mainFamily && (<>
        <div className="section">
          <div className="section-title-row">
            <label>第一代（父母）</label>
            <InfoTip text="系統預設一對父母（■ 父、● 母）。右側標籤可點擊切換婚姻狀態，滑鼠停在上面滾動滾輪也可以。子女人數變動時，父母會自動對回整排子女的正中央；位置被拉亂時，手動拖曳會吸附中線，出現綠色虛線就是對準了。" />
            {/* 開關：預設「一對」。打開變「兩對」，下面多一張第二對父母的卡片 */}
            <span className="status-badge" data-status={parents2On ? 'cohab' : 'none'}
                  title="再按一下切換：一對／兩對父母"
                  onClick={() => setParents2On(!parents2On)}
                  ref={el => wheelRef(el, [false, true], parents2On, setParents2On)}
                  style={{ marginLeft: 'auto' }}>{parents2On ? '兩對' : '一對'}</span>
            <span className="status-badge" data-status={g1Status}
                  onClick={cycleOnClick(G1_STATUSES, g1Status, setG1Status)}
                  ref={el => wheelRef(el, G1_STATUSES, g1Status, setG1Status)}
                  style={{ marginLeft: '6px' }}>{G1_LABELS[g1Status]}</span>
          </div>
        </div>

        {parents2On && (
          <div className="section">
            <div className="section-title-row">
              <label>第二對父母</label>
              <InfoTip text="收養、繼親或寄養的第二對父母，畫在第一對的右邊。右側標籤可切換類型（養父母／繼父母／寄養）與婚姻狀態。下方第二代成員勾選「二組」，才會連到這一對；收養與寄養的親子線畫成虛線，繼親是實線。關掉開關不會清掉勾選。" />
              <span className="status-badge" data-status="vertical"
                    onClick={cycleOnClick(P2_TYPES, parents2Type, setParents2Type)}
                    ref={el => wheelRef(el, P2_TYPES, parents2Type, setParents2Type)}
                    style={{ marginLeft: 'auto' }}>{P2_LABELS[parents2Type]}</span>
              <span className="status-badge" data-status={parents2Status}
                    onClick={cycleOnClick(G1_STATUSES, parents2Status, setParents2Status)}
                    ref={el => wheelRef(el, G1_STATUSES, parents2Status, setParents2Status)}
                    style={{ marginLeft: '6px' }}>{G1_LABELS[parents2Status]}</span>
            </div>
          </div>
        )}

        <div className="section">
          <div className="section-title-row">
            <label>第二代子女順序</label>
            <InfoTip text="輸入「男/女」(中文)、「M/F」(英文) 或「1/2」(數字)，即時產生子代節點。每位子女右側的標籤可切換伴侶狀態：選「同居」會把兩人之間畫成虛線，交往中（沒住在一起）的伴侶也用它。" />
          </div>
          <input type="text" value={gen2Str} onChange={e => onGen2Change(e.target.value, caretCount(e.target))} placeholder="例：女女男男女 或 FFMMF 或 11221" />
        </div>
        </>)}

        {mainFamily && gen2Cfg.length > 0 && (
          <div className="section">
            <label>第二代成員設定</label>
            {gen2Cfg.map((c, i) => (
              <div key={i}>
                <div className="child-row">
                  <span className={`child-icon ${c.gender === 'M' ? 'm' : 'f'}`}>{c.gender === 'M' ? '■' : '●'}</span>
                  <span className={`child-name ${c.gender === 'M' ? 'm' : 'f'}`}>{getGen2Title(i, gen2Cfg, indexId)}</span>
                  <div className="chk-wrap">
                    {parents2On && <label><input type="checkbox" checked={c.p2 || false} onChange={() => toggleP2(i)} /> 二組</label>}
                    <label><input type="checkbox" checked={c.isMulti || false} onChange={() => toggleMulti(i)} /> 多胞胎</label>
                    <span className="status-badge" data-status={c.partner || 'none'}
                          onClick={cycleOnClick(G2_STATUSES, c.partner || 'none', v => changePartner(i, v))}
                          ref={el => wheelRef(el, G2_STATUSES, c.partner || 'none', v => changePartner(i, v))}
                          style={{ marginLeft: '8px' }}>{G2_LABELS[c.partner || 'none']}</span>
                  </div>
                </div>
                {c.partner !== 'none' && (
                  <div className="gen3-block">
                    <label>↳ 第三代 (例: 男/女 或 M/F 或 1/2)</label>
                    <input type="text" value={c.g3Str} onChange={e => setG3(i, e.target.value, caretCount(e.target))} />
                    {/* 相鄰且都勾了多胞胎的孫輩，畫布上會從同一點分岔（跟第二代一樣） */}
                    {parseGenders(c.g3Str).length >= 2 && (
                      <div className="g3-multi-row">
                        {parseGenders(c.g3Str).map((g, k) => (
                          <label key={k} className="chk-wrap">
                            <input type="checkbox" checked={!!c.g3Multi?.[k]} onChange={() => toggleG3Multi(i, k)} />
                            <span className={`child-icon ${g === 'M' ? 'm' : 'f'}`}>{g === 'M' ? '■' : '●'}</span>{k + 1}
                          </label>
                        ))}
                        <span className="g3-multi-hint">多胞胎</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* 關係線畫法。放在這裡而不是收進舊圖修補面板：它是全站通用的偏好
            （有人本來就習慣下緣式），只是在對舊圖時特別用得到。 */}
        <div className="section section-inline">
          <label style={{ margin: 0 }}>🖇️ 關係線</label>
          <InfoTip text="家系圖的畫線沒有唯一規範。「中線式」是兩人符號側緣直接連一條（本站原本的畫法）；「下緣式」是各自從符號下緣垂一小段、在下方接成橫線，子女再從橫線往下（McGoldrick 一系教科書常見）。修補舊圖時挑跟原圖一樣的，新疊上去的線才不會是另一套文法。線寬同理，舊圖掃出來通常比較粗。兩個標籤都可以點擊或滾輪切換。" />
          <span className="status-badge" data-status={lineStyle}
                onClick={cycleOnClick(LINE_STYLES, lineStyle, setLineStyle)}
                ref={el => wheelRef(el, LINE_STYLES, lineStyle, setLineStyle)}
                style={{ marginLeft: 'auto' }}>{LINE_STYLE_LABELS[lineStyle]}</span>
          <span className="status-badge"
                onClick={cycleOnClick(LINE_WIDTHS, lineWidth, setLineWidth)}
                ref={el => wheelRef(el, LINE_WIDTHS, lineWidth, setLineWidth)}
                title="線寬">{lineWidth.toFixed(1)}</span>
        </div>

        <div className="section section-inline">
          <label style={{ margin: 0 }}>📝 文字方塊</label>
          <InfoTip text="單擊選取文字方塊（顯示框線）；雙擊可編輯內容；選取後可刪除或拖曳右下角縮放。" />
          <span className="status-badge" data-status={textDirection}
                onClick={cycleOnClick(TEXT_DIRS, textDirection, setTextDirection)}
                ref={el => wheelRef(el, TEXT_DIRS, textDirection, setTextDirection)}
                title="點擊或滾輪切換：橫式/直式">{TEXT_DIR_LABELS[textDirection]}</span>
          <button className="btn-soft tone-sage" onClick={addText} style={{ marginLeft: 'auto' }}>新增</button>
        </div>

        <div className="section">
          <div className="section-title-row">
            <label>🧩 自由擴充區</label>
            <InfoTip text="男性／女性／三角／寵物／生態圖：點按鈕即在畫布上新增一個獨立個體。「🔗 畫線」：依序點兩個物件就會連一條線，可選實線／粗線／虛線／鋸齒，想表示兩個家庭（例如原生家庭）之間的關係，就各放一個生態圖的圓取名後連起來。拖著新增的人靠近別人時會出現綠色「↓子女」小框：夫妻的在婚姻線下方，單身者在他正下方（單親）。放進去就成為子女，並回到原本的位置。寵物畫成菱形，拖到飼主身上會連一條細線；名字可以用文字方塊吸在旁邊。把新增的個體拖到目標人物上疊在一起放開，就會自動產生連線；生態圖新增後預設連結案主。按下「編輯」會把擴充個體改用藍色畫，方便跟原本的家系區分。" />
          </div>
          <div className="btn-row">
            <button className="btn-soft tone-dust" onClick={() => addFreeNode('M')}>男性</button>
            <button className="btn-soft tone-rose" onClick={() => addFreeNode('F')}>女性</button>
            <button className="btn-soft tone-mauve" onClick={() => addStandaloneNode('pregnancy')}>三角</button>
            <button className="btn-soft tone-sage" onClick={() => addStandaloneNode('pet')}>寵物</button>
            <button className="btn-soft tone-teal" onClick={addEcoNode}>生態圖</button>
            {/* 原本是個只能用滾輪切換的標籤（看起來像 tag，也沒人知道可以滾）。
                改成真的按鈕：點一下切換，滾輪仍然可用。 */}
            <button
              className={`btn-toggle ${extColorMode === 'blue' ? 'on' : ''}`}
              onClick={() => setExtColorMode(extColorMode === 'blue' ? 'black' : 'blue')}
              ref={el => wheelRef(el, EXT_COLOR_MODES, extColorMode, setExtColorMode)}
              title="切換擴充個體的顏色：一般／編輯（滾輪亦可）"
              aria-pressed={extColorMode === 'blue'}
            >{EXT_COLOR_LABELS[extColorMode]}</button>
          </div>
          <div className="btn-row" style={{ marginTop: '6px' }}>
            <button
              className={`btn-toggle ${mode === 'link' ? 'on' : ''}`}
              onClick={() => setMode(mode === 'link' ? null : 'link')}
              aria-pressed={mode === 'link'}
              title="畫線：依序點兩個物件，中間就多一條線（Esc 結束）"
            >🔗 畫線</button>
            {mode === 'link' && (
              <span className="status-badge" data-status={linkStyle}
                    onClick={cycleOnClick(LINK_STYLES, linkStyle, setLinkStyle)}
                    ref={el => wheelRef(el, LINK_STYLES, linkStyle, setLinkStyle)}
                    title={`${LINK_STYLE_HINTS[linkStyle]}（點擊或滾輪切換線型）`}>{LINK_STYLE_LABELS[linkStyle]}</span>
            )}
          </div>
          {mode === 'link' && (
            <div style={{ fontSize: '12px', color: 'var(--ink-soft)', marginTop: '6px' }}>
              {linkFrom ? '再點第二個物件完成連線（點空白處取消）' : '點第一個物件（人物、生態圖的圓、三角或寵物）'}
            </div>
          )}
        </div>

        <ImagePatchPanel
          bgImage={bgImage} setBgImage={setBgImage} importBgImage={importBgImage}
          bgErase={bgErase} setBgErase={setBgErase}
          eraseMode={eraseMode} setEraseMode={setEraseMode}
          eraseWidth={eraseWidth} setEraseWidth={setEraseWidth}
          bgAdjust={bgAdjust} setBgAdjust={setBgAdjust}
          mainFamily={mainFamily} setMainFamily={setMainFamily}
        />

        <CaseBar
          cases={cases} activeCaseId={activeCaseId} activeCase={activeCase} isSaved={isSaved}
          switchCase={switchCase} saveCase={saveCase} renameCase={renameCase}
          deleteCase={deleteCase} exportCase={exportCase} importCase={importCase}
          updateCaseMeta={updateCaseMeta} duplicateCase={duplicateCase} backupAll={backupAll} lastBackupAt={lastBackupAt}
          snapshots={snapshots} takeSnapshot={takeSnapshot}
          restoreSnapshot={restoreSnapshot} removeSnapshot={removeSnapshot}
        />

        <CustomLinkPanel
          customLinks={customLinks} setCustomLinks={setCustomLinks}
          doc={doc} patchDoc={patchDoc}
          nodes={nodes} freeNodes={freeNodes}
          updateCustomLink={updateCustomLink} deleteCustomLink={deleteCustomLink}
          childLinks={childLinks} marriageLineSegs={marriageLineSegs}
          removeChildLink={(id) => setChildLinks(prev => prev.filter(cl => cl.id !== id))}
        />

      </div>

      {/* SVG 畫布 */}
      <div className="canvas-wrap">
        {/* 生年 ⇄ 實歲：只有圖上真的有人填民國生年（82年次、民82…）才出現。
            放在畫布角落而不是左側面板：面板那一排（案主／同住／年齡）已經剛好
            塞滿 276px，多一顆就會把年齡擠到下一行。這顆是 HTML 按鈕，不在
            <svg> 裡，下載的圖不會有它。 */}
        <div className="canvas-float">
          <button type="button" className="canvas-undo-btn" onClick={undo} disabled={!canUndo}
                  title="復原（Ctrl+Z）" aria-label="復原">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                 strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
          {hasBirthYears && (
            <button type="button" className="canvas-float-btn"
                    onClick={() => setAgeDisplay(ageDisplay === 'age' ? 'raw' : 'age')}
                    aria-pressed={ageDisplay === 'age'}
                    title={`民國生年換算成今年滿幾歲（今年民國 ${rocYear} 年 − 生年；只有年份，生日未到的人會多算 1 歲）。35、35y 這類本來就是年齡的不受影響，已歿成員也不換算。只改顯示，填的字不會變。`}>
              {ageDisplay === 'age' ? '⇄ 顯示生年' : '⇄ 生年換實歲'}
            </button>
          )}
        </div>
        <svg ref={svgRef} width={svgW} height={svgH}
             onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp} onPointerCancel={onUp}
             onClick={(e) => {
               setSelectedTextId(null); setSelectedPolyId(null);
               /* 清除模式點在婚姻線上：清掉那條線的關係品質標記。點在人物上
                  不會走到這裡（節點的 onClick 已經 stopPropagation 並自行處理）。 */
               if (mode === 'clear') {
                 const lineId = hitTestLine(svgPt(e));
                 if (lineId) clearLineAttr(lineId);
                 return;
               }
               if (mode === 'link') { setLinkFrom(null); return; }
               // 快捷列表選中「關係線」或「獨立個體」這兩類符號時，點畫布即套用
               // ——點在節點上不會走到這裡（onClick(e,id) 已經 stopPropagation）。
               const sym = mode && SYMBOL_MAP[mode];
               if (!sym) return;
               const sp = svgPt(e);
               if (sym.kind === 'relLine') {
                 const lineId = hitTestLine(sp);
                 if (lineId) { toggleLineAttr(lineId, mode); recordUse(mode); }
               } else if (sym.kind === 'standalone') {
                 if (!hitTestNode(sp)) {
                   setFreeNodes(prev => [...prev, { id: newId('f_'), type: mode, x: sp.x, y: sp.y }]);
                   recordUse(mode);
                 }
               }
             }}
             style={{ background: '#fefefe', minWidth: '600px', cursor: (mode === 'cohab' && cohabMode === 'poly') || mode === 'link' ? 'crosshair' : undefined }}>
          <defs>
            <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="#f0f0f0" strokeWidth="0.5" /></pattern>
            {/* 橡皮擦遮罩：白＝留下、黑＝挖掉。用遮罩而不是在底圖上塗白色，
                去背 PNG 匯出時擦過的地方才會是真的透明，而不是白色筆跡 */}
            {bgImage && (
              <mask id="bg-erase-mask" maskUnits="userSpaceOnUse"
                    x={bgBox.x} y={bgBox.y} width={bgBox.w} height={bgBox.h}>
                {/* 筆跡存的是圖片自身的像素座標，所以整組套上跟底圖一樣的
                    位移與縮放 —— 底圖搬到哪，擦痕就跟到哪。 */}
                <g transform={`translate(${bgBox.x},${bgBox.y}) scale(${bgImage.scale || 1})`}>
                  <rect x="0" y="0" width={bgImage.w} height={bgImage.h} fill="white" />
                  {eraseStrokes.map((st, i) => (
                    <polyline
                      key={st.id || `draft${i}`}
                      points={st.pts.map(pt => pt.join(',')).join(' ')}
                      fill="none" stroke="black" strokeWidth={st.w}
                      strokeLinecap="round" strokeLinejoin="round"
                    />
                  ))}
                </g>
              </mask>
            )}
          </defs>
          <rect width="100%" height="100%" fill="url(#grid)" />

          {/* 舊圖底圖：畫在所有內容底下，新疊上去的符號才會蓋在舊圖上面 */}
          {bgImage && (
            <image
              href={bgImage.src} x={bgBox.x} y={bgBox.y}
              width={bgBox.w} height={bgBox.h}
              opacity={bgImage.opacity ?? DEFAULT_OPACITY}
              mask="url(#bg-erase-mask)"
              preserveAspectRatio="none"
              style={{ pointerEvents: 'none' }}
            />
          )}

          {mode === 'cohab' && cohabMode === 'poly' && (
            <rect width="100%" height="100%" fill="transparent" style={{ cursor: 'crosshair' }} onClick={e => { e.stopPropagation(); const sp = svgPt(e); const pt = { x: sp.x, y: sp.y }; if (draftPoly.length >= 3 && Math.sqrt(Math.pow(pt.x - draftPoly[0].x,2) + Math.pow(pt.y - draftPoly[0].y,2)) < 15) { setPolygons(p => [...p, { id: newId('pg_'), pts: draftPoly }]); setDraftPoly([]); setMousePos(null); return; } setDraftPoly(p => [...p, pt]); }} />
          )}

          {cohabitationBox && cohabitationBox.type === 'single' && <rect x={cohabitationBox.x} y={cohabitationBox.y} width={cohabitationBox.w} height={cohabitationBox.h} fill="none" stroke="#ef4444" strokeWidth="2.5" strokeDasharray={cohabSolid ? "0" : "8,6"} rx="15" />}
          {cohabitationBox && cohabitationBox.type === 'poly' && <path d={getSmoothPath(cohabitationBox.points, true)} fill="none" stroke="#ef4444" strokeWidth="2.5" strokeDasharray={cohabSolid ? "0" : "8,6"} strokeLinejoin="round" />}

          {polygons.map(pg => (
            <g key={pg.id}>
              <path d={getSmoothPath(pg.pts, true)} fill="rgba(239, 68, 68, 0.05)" stroke="#ef4444" strokeWidth="2.5" strokeDasharray={cohabSolid ? "0" : "8,6"} strokeLinejoin="round" style={{ cursor: !mode ? 'pointer' : undefined }} onClick={e => { if (!mode) { e.stopPropagation(); setSelectedPolyId(pg.id); } }} onDoubleClick={e => { e.stopPropagation(); setPolygons(p => p.filter(x => x.id !== pg.id)); setSelectedPolyId(null); }} />
              {selectedPolyId === pg.id && pg.pts.map((pt, idx) => <circle key={`v${idx}`} cx={pt.x} cy={pt.y} r={6} fill="#3b82f6" stroke="white" strokeWidth="1.5" style={{ cursor: 'crosshair', touchAction: 'none' }} onPointerDown={e => { e.stopPropagation(); const sp = svgPt(e); setDragVertex({ polyId: pg.id, index: idx, ox: sp.x - pt.x, oy: sp.y - pt.y }); }} />)}
            </g>
          ))}

          {draftPoly.length > 0 && (
            <g>
              {draftPoly.length >= 2 && <path d={getSmoothPath(draftPoly, false)} fill="none" stroke="#ef4444" strokeWidth="2.5" strokeDasharray="8,6" strokeLinejoin="round" strokeLinecap="round" pointerEvents="none" />}
              {mousePos && <line x1={draftPoly[draftPoly.length - 1].x} y1={draftPoly[draftPoly.length - 1].y} x2={mousePos.x} y2={mousePos.y} stroke="#ef4444" strokeWidth="1.5" strokeDasharray="4,4" opacity="0.6" pointerEvents="none" />}
              {draftPoly.map((pt, i) => <circle key={`d${i}`} cx={pt.x} cy={pt.y} r={i === 0 && draftPoly.length >= 3 ? 8 : 5} fill={i === 0 ? '#10b981' : '#ef4444'} stroke="white" strokeWidth="1.5" pointerEvents="none" />)}
            </g>
          )}

          {/* 世代標尺跟著主家系走：舊圖修補模式下沒有 G1／G2／G3 這種欄位概念 */}
          {mainFamily && <text x="16" y={GEN_Y[0] + 5} fontSize="12" fill="#b0b8c4" fontWeight="600" style={{fontFamily: TEXT_FONT}}>G1</text>}
          {mainFamily && gen2Cfg.length > 0 && <text x="16" y={GEN_Y[1] + 5} fontSize="12" fill="#b0b8c4" fontWeight="600" style={{fontFamily: TEXT_FONT}}>G2</text>}
          {mainFamily && gen2Cfg.some(d => d.partner !== 'none' && d.g3Str) && <text x="16" y={GEN_Y[2] + 5} fontSize="12" fill="#b0b8c4" fontWeight="600" style={{fontFamily: TEXT_FONT}}>G3</text>}

          {lines.map(ln => {
            const lineColor = ln.isExt && extColorMode === 'blue' ? '#3b82f6' : '#444';
            if (ln.type === 'marry') {
              /* 中線式是一條線，下緣式是「垂下—橫過—垂下」三段；離婚／分居的
                 斜線也跟著 geom.mid 走，切換畫法時記號不會留在原地。 */
              const geom = marriageGeom(pos(ln.a), pos(ln.b), lineStyle);
              const { x: midX, y: midY } = geom.mid;
              const els = geom.segs.map(([x1, y1, x2, y2], i) => (
                <line key={`${ln.id}-${i}`} x1={x1} y1={y1} x2={x2} y2={y2}
                      stroke={lineColor} strokeWidth={lineWidth}
                      strokeDasharray={ln.status === 'cohab' ? '8,6' : '0'} />
              ));
              if (ln.status === 'separated') els.push(<line key={`${ln.id}-s`} x1={midX-6} y1={midY+12} x2={midX+6} y2={midY-12} stroke={lineColor} strokeWidth={lineWidth} />);
              if (ln.status === 'divorced') els.push(<line key={`${ln.id}-d1`} x1={midX-8} y1={midY-8} x2={midX+8} y2={midY+8} stroke={lineColor} strokeWidth={lineWidth} />, <line key={`${ln.id}-d2`} x1={midX-8} y1={midY+8} x2={midX+8} y2={midY-8} stroke={lineColor} strokeWidth={lineWidth} />);
              return <g key={ln.id}>{els}</g>;
            }
            if (ln.type === 'pc') {
              const pA = pos(ln.pa), pB = pos(ln.pb), midX = (pA.x + pB.x) / 2;
              const kidPos = ln.kids.map(k => pos(k)); if (kidPos.length === 0) return null;
              /* 子女豎線從婚姻線接下去：中線式接在兩人中線上（豎線會穿過婚姻線），
                 下緣式接在下方那條橫線上。兩者都由 marriageGeom 算，不會各走各的。 */
              // 單親（pa === pb）：沒有婚姻線，豎線直接從家長符號的下緣往下
              const single = ln.pa === ln.pb;
              const coupleY = single ? pA.y + R : marriageGeom(pA, pB, lineStyle).barY;
              const topY = single || lineStyle === 'below' ? coupleY : coupleY + R;
              // 子女被拖到很靠近父母時，中點會跑到婚姻線上方，橫線就會反向
              const baseBarY = Math.max(topY + 10, (topY + kidPos[0].y - R) / 2);
              // barDrop：第二對父母那條親子線的橫線往下挪，才不會跟第一條疊在一起（上限是離子女頂端 6px）
              const barY = ln.barDrop ? Math.min(baseBarY + ln.barDrop, Math.max(baseBarY, kidPos[0].y - R - 6)) : baseBarY;
              const els = [];
              // 收養、寄養的親子線畫成虛線（家系圖慣例）；繼親與一般親子線是實線
              const pcDash = ln.dashed ? '6,4' : undefined;
              els.push(<line key={`${ln.id}-v`} x1={midX} y1={coupleY} x2={midX} y2={barY} stroke={lineColor} strokeWidth={lineWidth} strokeDasharray={pcDash} />);
              const groups = []; let cur = []; ln.kids.forEach((k, i) => { if (nodes.find(n => n.id === k)?.isMulti) cur.push(i); else { if (cur.length >= 2) groups.push(cur); cur = []; } }); if (cur.length >= 2) groups.push(cur);
              // 計算水平線端點：多胞胎用匯集中心點，非多胞胎用個體 X
              const barXs = kidPos.map((kp, j) => { const g = groups.find(x => x.includes(j)); return g ? g.map(i => kidPos[i].x).reduce((a, b) => a + b, 0) / g.length : kp.x; });
              els.push(<line key={`${ln.id}-h`} x1={Math.min(midX, ...barXs)} y1={barY} x2={Math.max(midX, ...barXs)} y2={barY} stroke={lineColor} strokeWidth={lineWidth} strokeDasharray={pcDash} />);
              kidPos.forEach((kp, j) => {
                const g = groups.find(x => x.includes(j));
                if (g) els.push(<line key={`${ln.id}-m${j}`} x1={g.map(i=>kidPos[i].x).reduce((a,b)=>a+b,0)/g.length} y1={barY} x2={kp.x} y2={kp.y - R} stroke={lineColor} strokeWidth={lineWidth} strokeDasharray={pcDash} />);
                else els.push(<line key={`${ln.id}-k${j}`} x1={kp.x} y1={barY} x2={kp.x} y2={kp.y - R} stroke={lineColor} strokeWidth={lineWidth} strokeDasharray={pcDash || kinshipDashFor(doc.nodeAttrs[ln.kids[j]])} />);
                /* 放進子女區才連上的子女：他那一段豎線可以雙擊解除（跟其他關係線
                   一樣雙擊刪除，Ctrl+Z 可還原）。填表產生的子女不給刪——那要回左側
                   面板改人數。透明的粗線只負責好點，畫面上看不到。 */
                /* 這個人可能同時掛在兩對父母底下（表格決定的那對＋放進子女區的另一對）：
                   只有「放進子女區的那一對」這一段才能雙擊解除，別把原本那條也當成可刪的。 */
                const cl = childLinks.find(c => {
                  if (c.childId !== ln.kids[j]) return false;
                  if (c.parentId) return ln.pa === c.parentId && ln.pb === c.parentId;
                  const sg = marriageLineSegs.find(x => x.id === c.lineId);
                  return !!sg && ((sg.a === ln.pa && sg.b === ln.pb) || (sg.a === ln.pb && sg.b === ln.pa));
                });
                if (cl) els.push(
                  <line key={`${ln.id}-hit${j}`} className={NO_EXPORT} x1={kp.x} y1={barY} x2={kp.x} y2={kp.y - R}
                        stroke="transparent" strokeWidth="12" style={{ cursor: 'pointer' }}
                        onDoubleClick={e => { e.stopPropagation(); setChildLinks(prev => prev.filter(c => c.id !== cl.id)); }}>
                    <title>雙擊解除這段親子關係</title>
                  </line>
                );
              });
              /* 整組都是放進子女區才有的（pcx-…）：從父母往下那一段與手足橫線也能
                 雙擊，一次解除這對父母底下所有放進來的子女。 */
              if (ln.id.startsWith('pcx-')) {
                const ids = childLinks.filter(c => ln.kids.includes(c.childId)).map(c => c.id);
                const removeAll = async (e) => {
                  e.stopPropagation();
                  if (ids.length > 1 && !(await confirmDialog({
                    title: `解除 ${ids.length} 位子女的親子關係？`,
                    message: '人會留在畫布上，只是不再連到這對父母。可用「復原」還原。',
                    confirmText: '解除', danger: true,
                  }))) return;
                  setChildLinks(prev => prev.filter(c => !ids.includes(c.id)));
                };
                const hx1 = Math.min(midX, ...barXs), hx2 = Math.max(midX, ...barXs);
                els.push(
                  <g key={`${ln.id}-hitbar`} className={NO_EXPORT} style={{ cursor: 'pointer' }} onDoubleClick={removeAll}>
                    <title>雙擊解除這對父母底下放進來的子女</title>
                    <line x1={midX} y1={coupleY} x2={midX} y2={barY} stroke="transparent" strokeWidth="12" />
                    <line x1={hx1} y1={barY} x2={hx2} y2={barY} stroke="transparent" strokeWidth="12" />
                  </g>
                );
              }
              return <g key={ln.id}>{els}</g>;
            } return null;
          })}

          {/* 拖曳時的對齊參考線：綠色＝吸在中線上（例如父母正對子女中央），
              灰藍＝一般的對齊到其他人。放開滑鼠就消失，不會被匯出。 */}
          {snapGuide && (
            <g pointerEvents="none">
              {snapGuide.x != null && <line x1={snapGuide.x} y1="0" x2={snapGuide.x} y2={svgH} stroke={snapGuide.center ? '#10b981' : '#94a3b8'} strokeWidth="1.5" strokeDasharray="6,5" opacity="0.9" />}
              {snapGuide.y != null && <line x1="0" y1={snapGuide.y} x2={svgW} y2={snapGuide.y} stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="6,5" opacity="0.9" />}
            </g>
          )}

          {/* === 所有節點 (原生 + 自由人物) 共用渲染 === */}
          {[
            ...nodes.map(nd => ({ id: nd.id, gender: nd.gender, ...pos(nd.id), stroke: nd.isExt && extColorMode === 'blue' ? '#3b82f6' : '#333', dash: undefined, isFree: false })),
            ...freeNodes.filter(fn => fn.type !== 'eco' && !STANDALONE_TYPES.includes(fn.type)).map(fn => ({ id: fn.id, gender: fn.gender, x: fn.x, y: fn.y, stroke: extColorMode === 'blue' ? '#3b82f6' : '#333', dash: undefined, isFree: true }))
          ].map(nd => {
            const isIP = nd.id === indexId;
            const isDouble = isIP && ipStyle === 'double';
            const fill = isIP && !isDouble ? '#1e293b' : 'white';
            const txtC = isIP && !isDouble ? 'white' : '#333';
            const overlayDark = isIP && !isDouble ? 'white' : '#333';
            const isEditAge = editingAgeId === nd.id, ageRaw = ages[nd.id] || '';
            // 編輯時給原字串，畫出來的是依「原樣／實歲」換算後的字（見 utils/age.js）
            const ageVal = displayAge(ageRaw, ageDisplay, { rocYear, deceased: deceasedIds.includes(nd.id) });
            return (
              <g key={nd.id} transform={`translate(${nd.x},${nd.y})`} style={{ cursor: drag?.id === nd.id ? 'grabbing' : 'grab', touchAction: 'none' }}
                 onPointerDown={e => onDown(e, nd.id)} onClick={e => onClick(e, nd.id)}
                 onDoubleClick={async e => {
                   e.stopPropagation();
                   /* 雙擊固定代表「刪除擴充個體」，不再看年齡臉色——年齡已經是
                      獨立模式（單擊輸入），原本「年齡開著就不能雙擊刪除」的衝突
                      跟著消失。年齡模式下雙擊等於連點兩次，交給單擊處理就好。 */
                   if (mode === 'age' || mode === 'link' || !nd.isFree) return;
                   if (await confirmDialog({ title: '刪除這個擴充個體？', message: '相關的連線也會一併刪除，可用「復原」還原。', confirmText: '刪除', danger: true })) {
                     forgetFreeNode(nd.id);
                     setCustomLinks(prev => prev.filter(l => l.sourceId !== nd.id && l.targetId !== nd.id));
                     setFreeNodes(prev => prev.filter(fn => fn.id !== nd.id));
                   }
                 }}>
                {isDouble && (nd.gender === 'M'
                  ? <rect x={-(R+5)} y={-(R+5)} width={SZ+10} height={SZ+10} fill="none" stroke={nd.stroke} strokeWidth="2.5" rx="3" pointerEvents="none" />
                  : <circle cx="0" cy="0" r={R+5} fill="none" stroke={nd.stroke} strokeWidth="2.5" pointerEvents="none" />)}
                {nd.gender === 'M'
                  ? <rect x={-R} y={-R} width={SZ} height={SZ} fill={fill} stroke={nd.stroke} strokeWidth="2.5" rx="2" strokeDasharray={nd.dash} />
                  : <circle cx="0" cy="0" r={R} fill={fill} stroke={nd.stroke} strokeWidth="2.5" strokeDasharray={nd.dash} />}
                {/* 健康狀況：半邊填色（左＝精神、右＝生理、下＝成癮，可並存）。
                    同一節點內一律同色，病因靠位置區分。分界線只畫在填色與
                    留白的交界，兩塊填色之間不畫 —— 否則「左半＋下半」會在
                    正中央被畫出一個十字（見 divisionSegments 的說明）。 */}
                {(() => {
                  const halves = healthHalvesFor(doc.nodeAttrs[nd.id]);
                  if (!halves.length) return null;
                  return (
                    <g pointerEvents="none">
                      {halves.map(side => (
                        <path key={side} d={halfPath(nd.gender, side, R)} fill={CLINICAL_FILL} />
                      ))}
                      {divisionSegments(halves, R).map(([x1, y1, x2, y2], i) => (
                        <line key={i} x1={x1} y1={y1} x2={x2} y2={y2}
                              stroke={CLINICAL_STROKE} strokeWidth={CLINICAL_STROKE_W} />
                      ))}
                    </g>
                  );
                })()}
                {/* 慢性病：左上四分之一填色，跟「身心障礙」的半邊實心同色，
                    不用淡紫色系以免被誤認成精神／生理疾病那組標記。
                    跟上面的半邊系統各自獨立畫——只有一個象限，套不進
                    「halves 組合」那套邏輯，也沒有必要畫額外的分界線。 */}
                {doc.nodeAttrs[nd.id]?.includes('chronicIllness') && (
                  <path d={quarterPath(nd.gender, R)} fill={overlayDark} pointerEvents="none" />
                )}
                {/* 工具箱拖曳經過時的高亮：只是預覽，放開才會真的貼上 */}
                {symbolDrag?.hoverId === nd.id && (nd.gender === 'M'
                  ? <rect x={-(R+8)} y={-(R+8)} width={SZ+16} height={SZ+16} rx="5" fill="none" stroke="#3b82f6" strokeWidth="2.5" strokeDasharray="5,4" pointerEvents="none" />
                  : <circle cx="0" cy="0" r={R+8} fill="none" stroke="#3b82f6" strokeWidth="2.5" strokeDasharray="5,4" pointerEvents="none" />)}
                {disabledIds.includes(nd.id) && (nd.gender === 'M'
                  ? <path d={`M 0,${-R} L ${-R+2},${-R} A 2,2 0 0,0 ${-R},${-R+2} L ${-R},${R-2} A 2,2 0 0,0 ${-R+2},${R} L 0,${R} Z`} fill={overlayDark} pointerEvents="none" />
                  : <path d={`M 0,${-R} A ${R},${R} 0 0,0 0,${R} Z`} fill={overlayDark} pointerEvents="none" />)}
                {isEditAge ? (
                  <foreignObject x={-R} y={-10} width={SZ} height={20}>
                    <input autoFocus defaultValue={ageRaw}
                      onBlur={e => finishEditingAge(nd.id, e.target.value)}
                      onKeyDown={e => { e.stopPropagation(); if(e.key === 'Enter') finishEditingAge(nd.id, e.target.value); }}
                      style={{ width: '100%', height: '100%', textAlign: 'center', fontSize: '13px', fontFamily: TEXT_FONT, border: 'none', background: 'transparent', outline: 'none', color: txtC, fontWeight: 'bold', padding: 0 }} />
                  </foreignObject>
                ) : (
                  <>
                    {isIP && !ageVal && <text x="0" y="4" textAnchor="middle" fontSize="11" fontWeight={isIP && !isDouble ? 'normal' : 'bold'} fill={isDouble ? '#ef4444' : txtC} stroke={isIP && !isDouble ? '#1e293b' : 'white'} strokeWidth={isIP && !isDouble ? 0 : 3} paintOrder="stroke" strokeLinejoin="round" style={{fontFamily: TEXT_FONT, pointerEvents: 'none'}}>案主</text>}
                    {ageVal && <text x="0" y="4" textAnchor="middle" fontSize="13" fontWeight="bold" fill={txtC} stroke={isIP && !isDouble ? '#1e293b' : 'white'} strokeWidth={isIP && !isDouble ? 0 : 3} paintOrder="stroke" strokeLinejoin="round" style={{fontFamily: TEXT_FONT, pointerEvents: 'none'}}>{ageVal}</text>}
                  </>
                )}
                {deceasedIds.includes(nd.id) && <g pointerEvents="none">
                  <line x1={-R} y1={-R} x2={R} y2={R} stroke="white" strokeWidth="5" strokeLinecap="round" />
                  <line x1={R} y1={-R} x2={-R} y2={R} stroke="white" strokeWidth="5" strokeLinecap="round" />
                  <line x1={-R} y1={-R} x2={R} y2={R} stroke={overlayDark} strokeWidth="2.5" />
                  <line x1={R} y1={-R} x2={-R} y2={R} stroke={overlayDark} strokeWidth="2.5" />
                </g>}
              </g>
            );
          })}

          {/* === 生態圖節點 (鈷藍色動態橢圓) === */}
          {freeNodes.filter(fn => fn.type === 'eco').map(ecoNode => {
            const rx = ecoRx(ecoNode.text);
            const isEditingThis = editingEcoId === ecoNode.id;
            return (
              <g key={ecoNode.id} transform={`translate(${ecoNode.x},${ecoNode.y})`} style={{ cursor: drag?.id === ecoNode.id ? 'grabbing' : 'grab', touchAction: 'none' }}
                 onPointerDown={e => onDown(e, ecoNode.id)}
                 onClick={e => { if (mode !== 'link') return; e.stopPropagation(); if (nodeDragMoved.current) { nodeDragMoved.current = false; return; } pickLinkNode(ecoNode.id); }}
                 onDoubleClick={e => { e.stopPropagation(); if (mode !== 'link') setEditingEcoId(ecoNode.id); }}>
                <ellipse cx="0" cy="0" rx={rx} ry={ECO_RY} fill="#2563eb" stroke="#1e40af" strokeWidth="2.5" />
                {isEditingThis ? (
                  <foreignObject x={-rx + 4} y={-14} width={(rx - 4) * 2} height={28}>
                    <input autoFocus defaultValue={ecoNode.text || ''}
                      onBlur={e => finishEditingEco(ecoNode.id, e.target.value)}
                      onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') finishEditingEco(ecoNode.id, e.target.value); }}
                      style={{ width: '100%', height: '100%', textAlign: 'center', fontSize: '13px', fontFamily: TEXT_FONT, border: 'none', background: 'transparent', outline: 'none', color: 'white', fontWeight: 'bold', padding: 0 }} />
                  </foreignObject>
                ) : (
                  <text x="0" y="4" textAnchor="middle" fontSize="13" fontWeight="bold" fill="white" style={{ fontFamily: TEXT_FONT, pointerEvents: 'none' }}>{ecoNode.text || ''}</text>
                )}
              </g>
            );
          })}

          {/* === 獨立個體節點 (懷孕／流產／死產，三角形) === */}
          {freeNodes.filter(fn => STANDALONE_TYPES.includes(fn.type)).map(fn => {
            const r = standaloneRadius(fn.type);
            const isPet = fn.type === 'pet';
            const hasCross = !isPet && fn.type !== 'pregnancy';
            return (
              <g key={fn.id} transform={`translate(${fn.x},${fn.y})`} style={{ cursor: drag?.id === fn.id ? 'grabbing' : 'grab', touchAction: 'none' }}
                 onPointerDown={e => onDown(e, fn.id)}
                 onClick={e => { if (mode !== 'link') return; e.stopPropagation(); if (nodeDragMoved.current) { nodeDragMoved.current = false; return; } pickLinkNode(fn.id); }}
                 onDoubleClick={async e => {
                   e.stopPropagation();
                   if (mode === 'link') return;
                   if (await confirmDialog({ title: `刪除這個${SYMBOL_MAP[fn.type]?.label || '標記'}？`, message: '相關的連線也會一併刪除，可用「復原」還原。', confirmText: '刪除', danger: true })) {
                     forgetFreeNode(fn.id);
                     setCustomLinks(prev => prev.filter(l => l.sourceId !== fn.id && l.targetId !== fn.id));
                     setFreeNodes(prev => prev.filter(f => f.id !== fn.id));
                   }
                 }}>
                <path d={isPet ? diamondPath(r) : trianglePath(r)} fill="white" stroke="#333" strokeWidth="2.5" strokeLinejoin="round" />
                {hasCross && triangleCrossLines(r).map(([x1, y1, x2, y2], i) => (
                  <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#333" strokeWidth="1.5" pointerEvents="none" />
                ))}
                <title>{SYMBOL_MAP[fn.type]?.label}</title>
              </g>
            );
          })}

          {/* === 自訂連線 (customLinks) === */}
          {customLinks.map(lnk => {
            const sp = pos(lnk.sourceId), tp = pos(lnk.targetId);
            const isEcoLink = lnk.type === 'eco';
            const isAnnotationLink = lnk.type === 'annotation';

            if (isPlainLink(lnk)) {
              // 生態圖／獨立個體註記連線：三角函數邊緣偵測，線條精準停在半徑邊緣
              const srcNode = nodes.find(n => n.id === lnk.sourceId) || freeNodes.find(fn => fn.id === lnk.sourceId);
              const tgtNode = nodes.find(n => n.id === lnk.targetId) || freeNodes.find(fn => fn.id === lnk.targetId);
              // 一端的人不見了（例如第二代人數改少），線就不畫，免得拉到畫布左上角
              if (!srcNode || !tgtNode) return null;

              const dx = tp.x - sp.x, dy = tp.y - sp.y;
              const angle = Math.atan2(dy, dx);

              const getRadius = (node, ang) => {
                if (node?.type === 'eco') {
                  const rx = ecoRx(node.text);
                  return (rx * ECO_RY) / Math.sqrt(Math.pow(ECO_RY * Math.cos(ang), 2) + Math.pow(rx * Math.sin(ang), 2));
                }
                if (node?.type === 'pet') return diamondEdge(standaloneRadius(), ang);
                if (STANDALONE_TYPES.includes(node?.type)) return standaloneRadius(node.type);
                if (node?.gender === 'M') {
                  const cosA = Math.abs(Math.cos(ang)), sinA = Math.abs(Math.sin(ang));
                  return cosA > sinA ? R / cosA : R / sinA;
                }
                return R;
              };

              const r1 = getRadius(srcNode, angle);
              const r2 = getRadius(tgtNode, angle + Math.PI);

              const x1 = sp.x + Math.cos(angle) * r1, y1 = sp.y + Math.sin(angle) * r1;
              const x2 = tp.x - Math.cos(angle) * r2, y2 = tp.y - Math.sin(angle) * r2;

              const cStroke = isEcoLink ? '#2563eb' : isAnnotationLink ? '#8b5cf6' : '#444';
              const style = linkStyleOf(lnk);
              const spec = linkStrokeSpec(style, isEcoLink || !isAnnotationLink ? 2 : 1.5);
              const segs = Math.max(4, Math.round(Math.hypot(x2 - x1, y2 - y1) / 12));
              return (
                <g key={lnk.id}>
                  {style === 'zigzag'
                    ? <polyline points={zigzagPoints(x1, y1, x2, y2, 5, segs)} fill="none" stroke={cStroke} strokeWidth={spec.strokeWidth} strokeLinejoin="round" />
                    : <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={cStroke} strokeWidth={spec.strokeWidth} strokeDasharray={spec.strokeDasharray} />}
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth="12" style={{ cursor: 'pointer' }} onDoubleClick={e => { e.stopPropagation(); deleteCustomLink(lnk.id); }} />
                </g>
              );
            }

            // 擴充關係的配偶線跟主家系走同一套畫法，兩邊才不會是兩種文法
            const geom = marriageGeom(sp, tp, lineStyle);
            const { x: midX, y: midY } = geom.mid;
            const [hx1, hy1, hx2, hy2] = geom.hit;
            const cStroke = extColorMode === 'blue' ? '#3b82f6' : '#444';
            return (
              <g key={lnk.id}>
                {geom.segs.map(([x1, y1, x2, y2], i) => (
                  <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={cStroke} strokeWidth={lineWidth}
                        strokeDasharray={lnk.status === 'cohab' ? '8,6' : undefined} />
                ))}
                {lnk.status === 'divorced' && <>
                  <line x1={midX-8} y1={midY-8} x2={midX+8} y2={midY+8} stroke={cStroke} strokeWidth={lineWidth} />
                  <line x1={midX-8} y1={midY+8} x2={midX+8} y2={midY-8} stroke={cStroke} strokeWidth={lineWidth} />
                </>}
                <line x1={hx1} y1={hy1} x2={hx2} y2={hy2} stroke="transparent" strokeWidth="12" style={{ cursor: 'pointer' }} onDoubleClick={e => { e.stopPropagation(); deleteCustomLink(lnk.id); }} />
              </g>
            );
          })}

          {/* 畫線工具：已經點了第一個物件，圈起來提示「再點另一個」。不進下載的圖 */}
          {mode === 'link' && linkFrom && (() => {
            const fn = freeNodes.find(f => f.id === linkFrom);
            const c = pos(linkFrom);
            return fn?.type === 'eco'
              ? <ellipse className={NO_EXPORT} cx={c.x} cy={c.y} rx={ecoRx(fn.text) + 6} ry={ECO_RY + 6} fill="none" stroke="#f59e0b" strokeWidth="3" strokeDasharray="6,4" pointerEvents="none" />
              : <circle className={NO_EXPORT} cx={c.x} cy={c.y} r={R + 8} fill="none" stroke="#f59e0b" strokeWidth="3" strokeDasharray="6,4" pointerEvents="none" />;
          })()}

          {/* 工具箱拖曳「關係品質」符號經過時的高亮：只是預覽，放開才會真的貼上 */}
          {symbolDrag?.hoverLineId && (() => {
            const seg = marriageLineSegs.find(s => s.id === symbolDrag.hoverLineId);
            if (!seg) return null;
            const [x1, y1, x2, y2] = marriageGeom(pos(seg.a), pos(seg.b), lineStyle).hit;
            return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#3b82f6" strokeWidth="7" strokeDasharray="5,4" opacity="0.5" pointerEvents="none" />;
          })()}

          {/* 子女放置區：只畫被拖的人附近的幾格，整張圖都冒出綠框會很亂 */}
          {childZones.length > 0 && (() => {
            if (!drag) return null;
            const me = pos(drag.id);
            return (
              <g className={NO_EXPORT} pointerEvents="none">
                {childZones.filter(z => Math.hypot(z.x - me.x, z.y - me.y) < 170).map(z => {
                  const on = z.key === childZoneKey;
                  return (
                    <g key={z.key} transform={`translate(${z.x},${z.y})`}>
                      <rect x="-22" y="-11" width="44" height="22" rx="11"
                            fill={on ? '#10b981' : 'rgba(16,185,129,0.12)'} stroke="#10b981" strokeWidth="1.5"
                            strokeDasharray={on ? undefined : '4,3'} />
                      <text y="4" textAnchor="middle" fontSize="11" fontWeight="700" fill={on ? 'white' : '#059669'}
                            style={{ fontFamily: TEXT_FONT }}>↓子女</text>
                    </g>
                  );
                })}
              </g>
            );
          })()}

          {/* === 關係品質標記 (疏離／衝突／斷絕／暴力，疊加在婚姻線上) === */}
          {Object.entries(doc.lineAttrs).map(([lineId, key]) => {
            const seg = marriageLineSegs.find(s => s.id === lineId);
            if (!seg) return null;
            const pa = pos(seg.a), pb = pos(seg.b);
            const isLeft = pa.x <= pb.x;
            const x1 = isLeft ? pa.x + R : pa.x - R, y1 = pa.y;
            const x2 = isLeft ? pb.x - R : pb.x + R, y2 = pb.y;
            const eraseW = 6;
            if (key === 'distant') return (
              <g key={`rel-${lineId}`} pointerEvents="none">
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="white" strokeWidth={eraseW} />
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#444" strokeWidth="2" strokeDasharray={DISTANT_DASH} />
              </g>
            );
            if (key === 'conflict' || key === 'violence') {
              const isViolence = key === 'violence';
              return (
                <g key={`rel-${lineId}`} pointerEvents="none">
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="white" strokeWidth={eraseW} />
                  <polyline points={zigzagPoints(x1, y1, x2, y2, isViolence ? 6 : 5)} fill="none" stroke={isViolence ? '#dc2626' : '#444'} strokeWidth={isViolence ? '2.5' : '2'} />
                </g>
              );
            }
            if (key === 'cutoff') return (
              <g key={`rel-${lineId}`} pointerEvents="none">
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="white" strokeWidth={eraseW} />
                {gapSegments(x1, y1, x2, y2).map(([sx1, sy1, sx2, sy2], i) => (
                  <line key={i} x1={sx1} y1={sy1} x2={sx2} y2={sy2} stroke="#444" strokeWidth="2" />
                ))}
              </g>
            );
            if (key === 'closeRelationship') return (
              <g key={`rel-${lineId}`} pointerEvents="none">
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="white" strokeWidth={eraseW} />
                {doubleLineSegments(x1, y1, x2, y2).map(([sx1, sy1, sx2, sy2], i) => (
                  <line key={i} x1={sx1} y1={sy1} x2={sx2} y2={sy2} stroke="#444" strokeWidth="2" />
                ))}
              </g>
            );
            if (key === 'deteriorating') return (
              <g key={`rel-${lineId}`} pointerEvents="none">
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="white" strokeWidth={eraseW} />
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#444" strokeWidth="2" />
                {hatchSegments(x1, y1, x2, y2).map(([sx1, sy1, sx2, sy2], i) => (
                  <line key={i} x1={sx1} y1={sy1} x2={sx2} y2={sy2} stroke="#444" strokeWidth="2" />
                ))}
              </g>
            );
            return null;
          })}

          {resolvedTexts.map(t => (
            <TextBoxItem
              key={t.id} t={t}
              isSel={selectedTextId === t.id} isEditing={editingTextId === t.id}
              anchorPt={t.anchor ? targetPos(t.anchor.id) : null}
              onPointerDown={e => onTextDown(e, t.id)}
              onClick={e => onTextClick(e, t.id)}
              onDoubleClick={e => onTextDoubleClick(e, t.id)}
              onFinishEdit={val => finishEditingText(t.id, val)}
              onDelete={() => deleteText(t.id)}
              onDuplicate={() => duplicateSelectedText(t.id)}
              onResizeDown={e => onResizeDown(e, t.id)}
              onCycleAlign={() => cycleTextAlign(t.id)}
            />
          ))}

          {/* 底圖定位框：拖框內搬動、拖四角等比縮放，方向鍵可以微調一格。
              只服務編輯畫面，下載與列印前會被 stripEditorOnly 拿掉。 */}
          {bgAdjust && bgImage && (
            <g className={NO_EXPORT}>
              <rect
                x={bgBox.x} y={bgBox.y} width={bgBox.w} height={bgBox.h}
                fill="rgba(59, 130, 246, 0.06)" stroke="#3b82f6"
                strokeWidth="2" strokeDasharray="10,7"
                style={{ cursor: 'move', touchAction: 'none' }}
                onPointerDown={e => {
                  e.stopPropagation();
                  const sp = svgPt(e);
                  setBgDrag({ kind: 'move', ox: sp.x - bgBox.x, oy: sp.y - bgBox.y });
                }}
                onClick={e => e.stopPropagation()}
              />
              {BG_HANDLES.map(([sx, sy]) => (
                <circle
                  key={`${sx}${sy}`}
                  cx={sx < 0 ? bgBox.x : bgBox.x + bgBox.w}
                  cy={sy < 0 ? bgBox.y : bgBox.y + bgBox.h}
                  r="9" fill="#3b82f6" stroke="white" strokeWidth="2"
                  style={{ cursor: sx === sy ? 'nwse-resize' : 'nesw-resize', touchAction: 'none' }}
                  onPointerDown={e => {
                    e.stopPropagation();
                    // 錨點是被拖那一角的對角：縮放時對角固定不動
                    setBgDrag({
                      kind: 'resize', sx, sy,
                      ax: sx < 0 ? bgBox.x + bgBox.w : bgBox.x,
                      ay: sy < 0 ? bgBox.y + bgBox.h : bgBox.y,
                    });
                  }}
                  onClick={e => e.stopPropagation()}
                />
              ))}

              {/* 符號大小參考圈：跟畫布上的人物一樣是 SZ 單位。縮放舊圖時拿它
                  比對圖上的圓圈方塊，就能把舊圖縮到跟新符號同一個尺度 ——
                  不必猜百分比，也不用去改 App 這邊的符號大小。 */}
              {bgCursor && (
                <g pointerEvents="none">
                  <circle cx={bgCursor.x} cy={bgCursor.y} r={R}
                          fill="none" stroke="#3b82f6" strokeWidth="1.5" strokeDasharray="4,3" />
                  <text x={bgCursor.x + R + 6} y={bgCursor.y + 4} fontSize="11" fill="#3b82f6"
                        fontWeight="600" style={{ fontFamily: TEXT_FONT }}>符號大小</text>
                </g>
              )}
            </g>
          )}

          {/* 橡皮擦模式的擷取層：蓋在最上面，讓節點與文字方塊在擦除時不會被誤拖。 */}
          {eraseMode && bgImage && (
            <rect
              className={NO_EXPORT}
              width="100%" height="100%" fill="transparent"
              // 有預覽圈就把系統游標藏起來，兩個指標同時在畫面上反而分心
              style={{ cursor: eraseCursor ? 'none' : 'crosshair', touchAction: 'none' }}
              onPointerDown={eraseStart}
              onPointerMove={eraseMoveTo}
              onPointerUp={eraseEnd}
              onPointerLeave={() => { eraseEnd(); setEraseCursor(null); }}
              onPointerCancel={eraseEnd}
              onClick={e => e.stopPropagation()}
            />
          )}

          {/* 筆刷預覽圈：擦之前先看得到會擦掉多大一塊，才不用試一次退一次 */}
          {eraseMode && bgImage && eraseCursor && (
            <circle
              className={NO_EXPORT}
              cx={eraseCursor.x} cy={eraseCursor.y} r={eraseWidth / 2}
              fill="rgba(59, 130, 246, 0.12)" stroke="#3b82f6" strokeWidth="1.5"
              pointerEvents="none"
            />
          )}
        </svg>
      </div>

      {/* 跟著游標的拖曳分身：讓使用者清楚知道手上拿著哪個符號 */}
      {symbolDrag && (
        <div className="sym-ghost" style={{ left: symbolDrag.x, top: symbolDrag.y }}>
          <SymbolPreview symbol={SYMBOL_MAP[symbolDrag.key]} size={18} />
          {SYMBOL_MAP[symbolDrag.key].label}
        </div>
      )}
    </div>
  );
};

export default GenogramTab;
