import { useCallback, useEffect, useMemo, useState } from 'react';
import GenogramTab from './components/GenogramTab';
import HelpDrawer from './components/HelpDrawer';
import UpdatesButton from './components/UpdatesButton';
import RecordTab from './components/RecordTab';
import { useCaseDoc } from './hooks/useCaseDoc';
import { useFullscreen } from './hooks/useFullscreen';
import { idsWithAttr } from './utils/caseDoc';
import { feedbackUrl } from './utils/feedback';
import { alertDialog } from './utils/dialog';
import DialogHost from './components/DialogHost';
import pkg from '../package.json';
import './styles.css';

const App = () => {
  /* --- 頁籤狀態（純 UI，不屬於案件文件） --- */
  const [activeTab, setActiveTab] = useState('genogram');
  const [helpOpen, setHelpOpen] = useState(false);

  /* 全螢幕切換。手機畫面本來就窄，收掉瀏覽器網址列與工具列能多出可觀的
   * 畫布高度；iPhone 版 Safari 不支援時改用提示引導「加入主畫面」。 */
  const fsFallback = useCallback((msg) => { alertDialog({ title: '全螢幕模式', message: msg }); }, []);
  const {
    active: fsActive, supported: fsSupported, standalone: fsStandalone,
    toggle: toggleFullscreen,
  } = useFullscreen(fsFallback);
  /* 不支援 Fullscreen API、又已經以獨立 App 執行（iPhone 使用者照著提示
   * 加入主畫面之後就是這個狀態）：畫面上已經沒有瀏覽器介面可以再收，
   * 按鈕留著只會給出一句做不到的建議，直接收掉。 */
  const showFsBtn = fsSupported || !fsStandalone;

  /* 「?」開啟說明書；輸入框內不攔截 */
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable) return;
      if (e.key === '?') { e.preventDefault(); setHelpOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* --- 案件文件：自動存檔 + 復原/重做的單一資料來源 --- */
  const {
    doc, setField, patchDoc, undo, canUndo, toggleNodeAttr, toggleLineAttr, clearNodeAttrs, clearLineAttr,
    cases, activeCaseId, activeCase, isSaved,
    switchCase, saveCase, renameCase, deleteCase, exportCase, importCase,
    updateCaseMeta, duplicateCase, backupAll, lastBackupAt,
    snapshots, takeSnapshot, restoreSnapshot, removeSnapshot,
  } = useCaseDoc();

  /* 節點標記以 nodeAttrs 為單一真相；這兩個陣列是給既有元件用的衍生值 */
  const deceasedIds = useMemo(() => idsWithAttr(doc.nodeAttrs, 'deceased'), [doc.nodeAttrs]);
  const disabledIds = useMemo(() => idsWithAttr(doc.nodeAttrs, 'disabled'), [doc.nodeAttrs]);

  return (
    <div className="app-shell">
      {/* 頂端全寬導覽列：左邊品牌、中間頁籤、右邊輔助功能。
          三段式是網頁通用的動線習慣——找「這是什麼」看左上角，找工具與說明
          看右上角，切換主要功能在中間，使用者不必先學才會用。

          <h1> 仍然是全站唯一主標題（SEO 需要語意化標題），只是從整段視覺隱藏
          改成「品牌名看得見、完整標語隱藏」：畫面上乾淨，爬蟲與螢幕報讀器
          讀到的仍是完整的一句話。品牌可點擊，回到預設的家系圖畫面。 */}
      <header className="top-navbar">
        <div className="navbar-inner">
          <h1 className="navbar-brand">
            <button
              type="button"
              className="brand-btn"
              onClick={() => setActiveTab('genogram')}
              title="回到家系圖繪製畫面"
            >
              <span className="brand-title">Geno-Link</span>
              <span className="brand-subtitle">線上家系圖</span>
            </button>
            <span className="sr-only">：社工、護理、諮商、個管等第一線工作者都適用的線上家系圖與個案紀錄產生器</span>
          </h1>

          <nav className="navbar-tabs" aria-label="功能切換">
            <button
              className={`tab-btn ${activeTab === 'genogram' ? 'active' : ''}`}
              onClick={() => setActiveTab('genogram')}
              aria-current={activeTab === 'genogram' ? 'page' : undefined}
            >📊 家系圖繪製</button>
            <button
              className={`tab-btn ${activeTab === 'record' ? 'active' : ''}`}
              onClick={() => setActiveTab('record')}
              aria-current={activeTab === 'record' ? 'page' : undefined}
            >📝 個案紀錄產生</button>
          </nav>

          <div className="navbar-actions">
            {/* 問題回報／功能建議：新分頁打開 Google 表單，只帶入環境資訊（版本、
                瀏覽器、螢幕、頁籤），不帶任何案件內容。見 utils/feedback.js。
                href 在按下去那一刻才算，拿到的是當下的頁籤與視窗大小。 */}
            <a
              className="icon-btn"
              href="#"
              target="_blank" rel="noopener noreferrer"
              onClick={e => {
                e.currentTarget.href = feedbackUrl({
                  version: pkg.version,
                  buildDate: typeof __BUILD_DATE__ !== 'undefined' ? __BUILD_DATE__ : '',
                  ua: navigator.userAgent,
                  width: window.innerWidth, height: window.innerHeight,
                  tab: activeTab === 'record' ? '個案紀錄' : '家系圖',
                });
              }}
              title="回報問題或建議功能（開啟 Google 表單，請勿填寫個案資料）"
              aria-label="回報問題或建議功能"
            >
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor"
                   strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3.5 4.5h13v8.5h-7l-3.5 3v-3h-2.5z" />
                <path d="M7 8.2h6M7 10.6h4" />
              </svg>
            </a>
            {/* 最近更新：想看才點，不會自己跳出來。內容在 utils/changelog.js */}
            <UpdatesButton />
            {/* 不支援的裝置照樣把按鈕留著（除非已是獨立 App）：按下去會給
                「加入主畫面」的替代做法，比整顆消失讓人不知道有沒有這功能好。
                狀態靠 aria-pressed 與 .is-on 表達，圖示維持同一個字符，
                不會因字型缺字而變成空白框。 */}
            {showFsBtn && (
              <button
                className={`icon-btn ${fsActive ? 'is-on' : ''}`}
                onClick={toggleFullscreen}
                title={
                  fsActive ? '退出全螢幕'
                    : fsSupported ? '全螢幕模式'
                    : '全螢幕模式（此裝置不支援，點擊看替代做法）'
                }
                aria-label={fsActive ? '退出全螢幕' : '進入全螢幕'}
                aria-pressed={fsActive}
              >⛶</button>
            )}
            <button
              className="help-btn"
              onClick={() => setHelpOpen(true)}
              title="使用說明（按 ? 也可開啟）"
              aria-label="使用說明"
            >?</button>
          </div>
        </div>
      </header>

      <HelpDrawer open={helpOpen} onClose={() => setHelpOpen(false)} />
      {/* 全站共用的確認／提示視窗，取代瀏覽器內建的 confirm／alert */}
      <DialogHost />

      {/* 頁籤一：家系圖（用 CSS display 控制，避免 unmount 丟失狀態）。
          .tab-pane 撐滿 top-navbar 以下的剩餘高度，讓左側面板可以用
          max-height:100% 精準貼齊視窗底部，不用猜測導覽列實際渲染
          高度（不同系統的中文字型度量不一樣，猜的像素值在別人的電腦上
          會不準）。 */}
      <div className="tab-pane" style={{ display: activeTab === 'genogram' ? 'flex' : 'none' }}>
        <GenogramTab
          doc={doc}
          setField={setField}
          patchDoc={patchDoc}
          undo={undo}
          canUndo={canUndo}
          toggleNodeAttr={toggleNodeAttr}
          toggleLineAttr={toggleLineAttr}
          clearNodeAttrs={clearNodeAttrs}
          clearLineAttr={clearLineAttr}

          cases={cases} activeCaseId={activeCaseId} activeCase={activeCase} isSaved={isSaved}
          switchCase={switchCase} saveCase={saveCase} renameCase={renameCase}
          deleteCase={deleteCase} exportCase={exportCase} importCase={importCase}
          updateCaseMeta={updateCaseMeta} duplicateCase={duplicateCase} backupAll={backupAll} lastBackupAt={lastBackupAt}

          snapshots={snapshots} takeSnapshot={takeSnapshot}
          restoreSnapshot={restoreSnapshot} removeSnapshot={removeSnapshot}

          gen2Str={doc.gen2Str} setGen2Str={setField('gen2Str')}
          gen2Cfg={doc.gen2Cfg} setGen2Cfg={setField('gen2Cfg')}
          indexId={doc.indexId} setIndexId={setField('indexId')}
          cohabMembers={doc.cohabMembers} setCohabMembers={setField('cohabMembers')}
          deceasedIds={deceasedIds}
          disabledIds={disabledIds}
          g1Status={doc.g1Status} setG1Status={setField('g1Status')}
          freeNodes={doc.freeNodes} setFreeNodes={setField('freeNodes')}
          customLinks={doc.customLinks} setCustomLinks={setField('customLinks')}
        />
      </div>

      {/* 頁籤二：個案紀錄產生器（同樣用 CSS display 控制） */}
      <div className="tab-pane" style={{ display: activeTab === 'record' ? 'flex' : 'none' }}>
        <RecordTab
          gen2Cfg={doc.gen2Cfg}
          indexId={doc.indexId}
          g1Status={doc.g1Status}
          parents2On={doc.parents2On}
          parents2Type={doc.parents2Type}
          parents2Status={doc.parents2Status}
          mainFamily={doc.mainFamily}
          cohabMembers={doc.cohabMembers}
          deceasedIds={deceasedIds}
          disabledIds={disabledIds}
          customLinks={doc.customLinks}
          freeNodes={doc.freeNodes}
          childLinks={doc.childLinks}
          positions={doc.positions}
          subjInfo={doc.subjInfo}
          setSubjInfo={setField('subjInfo')}
          famExtras={doc.famExtras}
          setFamExtras={setField('famExtras')}
          recordEdit={doc.recordEdit}
          setRecordEdit={setField('recordEdit')}
        />
      </div>
    </div>
  );
};

export default App;
