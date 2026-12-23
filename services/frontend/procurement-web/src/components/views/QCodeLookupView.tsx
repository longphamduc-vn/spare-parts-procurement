import React, { useMemo, useState } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { Download, Repeat, ShoppingCart, Sparkles, Tag } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useToast } from '../common/Toast';
import { isSsoDataMode } from '../../data/dataMode';
import { SelectionBar, selectionButton } from '../common/SelectionBar';
import { NexacroItemInfo, lookupQCode } from '../../data/nexacroItems';
import { apiUrl } from '../../services/procurementApi';
import { itemsApi, type CatalogItem, type ItemStatus } from '../../services/itemsApi';
import { toItemInfo } from '../../services/qcodeSource';
import { qcodeStatusLabels } from '../../utils/qcodeStatusLabels';
import { CustomNameModal } from '../qcode/ItemModals';
import { ImagePreviewModal } from '../qcode/ImagePreviewModal';
import { DrawingCompareProvider } from '../qcode/drawingCompare';
import { DetailTarget } from '../qcode/ItemBadges';
import { QCodeDetailDrawer } from '../qcode/QCodeDetailDrawer';
import { RuleDrawer } from '../replenishment/RuleDrawer';
import { useDownloadTable } from '../../hooks/useDownloadTable';
import { stampedFileName } from '../../utils/csv';
import { parseCodeList } from '../../utils/qcodeFilters';
import { useQCodeEmsData } from '../../hooks/useQCodeEmsData';
import { useCodeList, useDrawingThumbs, useQCodeResults, useQCodeSelection } from '../qcode/lookup/useQCodeLookup';
import { qcodeCsvRows } from '../qcode/lookup/qcodeExport';
import { QCodeSearchBox } from '../qcode/lookup/QCodeSearchBox';
import { QCodeLookupToolbar } from '../qcode/lookup/QCodeLookupToolbar';
import { setViewState } from '../../hooks/useViewState';
import { CART_KIND_VIEW } from '../../utils/requisitionPurpose';
import { QCodeResultsSection, type QCodeRowActions } from '../qcode/lookup/QCodeResultsSection';
import { SubstituteAiDrawer } from '../qcode/substitute/SubstituteAiDrawer';
import type { SubstitutePart } from '../qcode/substitute/substituteExcel';
import { MAX_SUBSTITUTE_CODES } from '../qcode/substitute/useSubstituteSearch';

export const QCodeLookupView: React.FC = () => {
  const { getToken } = useAuth();
  const { language, t } = useLanguage();
  const statusLabels = qcodeStatusLabels(language);
  const ssoMode = isSsoDataMode();
  const { setActiveView } = useProcurement();
  const can = usePermissions();
  const { customNames, setCustomName, rulesByCode, groupByCode, addToCart, openReqsByCode } = useReplenishment();
  const notify = useToast();
  const download = useDownloadTable();

  const list = useCodeList();
  const { parsedCodes } = list;
  const [detailItem, setDetailItemState] = useState<NexacroItemInfo | null>(null);
  // Label clicked in the table: the drawer opens on its tab and highlights its row.
  const [detailFocus, setDetailFocus] = useState<{ target?: DetailTarget; key: number }>({ key: 0 });
  const openDetail = (item: NexacroItemInfo | null, target?: DetailTarget) => {
    setDetailItemState(item);
    setDetailFocus((f) => ({ target, key: f.key + 1 }));
  };
  const [ruleTarget, setRuleTarget] = useState<{ codes?: string[]; ruleIds?: string[] } | null>(null);
  const [previewItem, setPreviewItem] = useState<NexacroItemInfo | null>(null);
  const [nameItem, setNameItem] = useState<NexacroItemInfo | null>(null);
  const [exportingImages, setExportingImages] = useState(false);
  const [stockItems, setStockItems] = useState<NexacroItemInfo[] | null>(null);
  const [substituteParts, setSubstituteParts] = useState<SubstitutePart[] | null>(null);

  // SSO mode: the codes read from procurement-api / EMS, their status, and the refresh runs.
  const emsData = useQCodeEmsData(parsedCodes, (mapped) =>
    setDetailItemState((cur) => (cur ? (mapped.find((m) => m.item_code === cur.item_code) ?? cur) : null)),
  );
  const { apiItems, apiUnknown, statusByCode, setStatusByCode, refreshJob, refreshStarting } = emsData;

  const { baseItems, unknownCodes } = useMemo(() => {
    if (stockItems !== null) return { baseItems: stockItems, unknownCodes: [] };
    if (ssoMode) return { baseItems: apiItems, unknownCodes: apiUnknown };
    const found: NexacroItemInfo[] = [];
    const unknown: string[] = [];
    for (const c of parsedCodes) {
      const item = lookupQCode(c);
      if (item) found.push(item);
      else unknown.push(c);
    }
    return { baseItems: found, unknownCodes: unknown };
  }, [ssoMode, stockItems, apiItems, apiUnknown, parsedCodes]);

  const results = useQCodeResults(baseItems, parsedCodes, statusByCode, ssoMode);

  const handleStockResults = (items: CatalogItem[]) => {
    const mapped = items.map((it) => toItemInfo(it));
    const nextStatuses: Record<string, ItemStatus> = {};
    items.forEach((it) => {
      if (it.status) nextStatuses[it.item] = it.status;
    });
    if (Object.keys(nextStatuses).length > 0) {
      setStatusByCode((prev) => ({ ...prev, ...nextStatuses }));
    }
    setStockItems(mapped);
    results.setPage(0);
  };
  const { result, verdictFor, displayedItems, pageItems } = results;
  const selection = useQCodeSelection(pageItems, displayedItems);
  const { selected } = selection;
  const { thumbs, addThumb } = useDrawingThumbs(ssoMode, pageItems, previewItem !== null);

  /** Substitute group click: its codes join the list and the search runs again. */
  const addCodesToSearch = (codes: string[]) => {
    const merged = parseCodeList([list.submittedInput, ...codes].join('\n'));
    if (merged.length === parsedCodes.length) {
      notify(t('qcode.groupAlreadyListed'));
      return;
    }
    list.submit(merged);
    results.setPage(0);
    notify(t('qcode.groupAdded', { n: merged.length - parsedCodes.length }));
  };

  /** Codes the AI search found in EMS: back from a stock search to the code list, with them added. */
  const showSubstituteCodes = (codes: string[]) => {
    setStockItems(null);
    addCodesToSearch(codes);
  };

  const openSubstitutes = () => {
    const parts = displayedItems
      .filter((i) => selected.has(i.item_code))
      .map(({ item_code, description, maker, model }) => ({ item_code, description, maker, model }));
    setSubstituteParts(parts);
  };

  const addCodesToCart = (codes: string[]) => {
    const byCode = new Map(result.matching.map((i) => [i.item_code, i] as const));
    const blocked = codes.filter((c) => {
      const item = byCode.get(c) ?? (detailItem?.item_code === c ? detailItem : undefined);
      return item ? verdictFor(item).verdict === 'BLOCKED' : false;
    });
    if (blocked.length > 0) notify(`${statusLabels.skippedBlocked}: ${blocked.join(', ')}`);
    const allowed = codes.filter((c) => !blocked.includes(c));
    if (allowed.length === 0) return;
    const { added, skipped } = addToCart(allowed.map((itemCode) => ({ itemCode })));
    if (added.length === 0) return;
    const token = ssoMode ? getToken() : null;
    // Watching the code is a background nicety: the line is already in prep, so a failure is not shown.
    if (token) void itemsApi.watch(token, added, 'cart').catch(() => undefined);
    notify(t(skipped.length ? 'qcode.results.addedPrepSkipped' : 'qcode.results.addedPrep', { n: added.length, skipped: skipped.length }), {
      action: {
        label: t('qcode.results.open'),
        onClick: () => {
          setViewState(CART_KIND_VIEW, 'PURCHASE');
          setActiveView('purchase-prep');
        },
      },
    });
  };

  const addCodesToQuote = (codes: string[]) => {
    const { added, skipped } = addToCart(codes.map((itemCode) => ({ itemCode, fields: { purpose: 'QUOTE_ONLY' as const } })));
    if (added.length > 0) {
      const token = ssoMode ? getToken() : null;
      if (token) void itemsApi.watch(token, added, 'cart').catch(() => undefined);
      notify(t(skipped.length ? 'qcode.results.addedQuoteSkipped' : 'qcode.results.addedQuote', { n: added.length, skipped: skipped.length }));
    }
    setViewState(CART_KIND_VIEW, 'QUOTE_ONLY');
    setActiveView('purchase-prep');
  };

  const exportCsv = (items: NexacroItemInfo[]) => {
    const table = qcodeCsvRows(items, { language, verdictFor, customNames, openReqsByCode, rulesByCode, groupByCode });
    const hints = Object.fromEntries((table[0] ?? []).map((h, i) => [i, `Item field: ${h} (read-only).`]));
    download(stampedFileName('qcode_export', 'xlsx'), table, 'Q-Codes', { columnHints: true, hints, textCols: [0] });
  };

  const exportWithImages = async (items: NexacroItemInfo[]) => {
    const token = ssoMode ? getToken() : null;
    if (!token || items.length === 0) return;
    setExportingImages(true);
    try {
      const table = qcodeCsvRows(items, { language, verdictFor, customNames, openReqsByCode, rulesByCode, groupByCode });
      const headers = (table[0] ?? []).map(String);
      const rows = table.slice(1).map((r) => r.map((c) => String(c ?? '')));
      const resp = await fetch(apiUrl('/api/v1/drawings/export-xlsx'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          headers,
          rows,
          codes: items.map((i) => i.item_code),
          sheet_name: 'Q-Codes',
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = stampedFileName('qcode_export_images', 'xlsx');
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      notify(t('qcode.grid.exportFailed', { reason }), { tone: 'warning' });
    } finally {
      setExportingImages(false);
    }
  };

  const rowActions: QCodeRowActions = {
    openDetail,
    preview: setPreviewItem,
    editName: setNameItem,
    addRule: (codes) => setRuleTarget({ codes }),
    addToCart: addCodesToCart,
    addGroupToSearch: addCodesToSearch,
  };

  const lastSynced = useMemo(() => {
    let latest: string | null = null;
    for (const item of pageItems) {
      const st = statusByCode[item.item_code];
      const ts = st?.checked_at || st?.detail_checked_at || st?.stock_checked_at || st?.price_checked_at;
      if (ts && (!latest || ts > latest)) latest = ts;
    }
    return latest;
  }, [pageItems, statusByCode]);

  return (
    <DrawingCompareProvider>
      <div className="space-y-4 w-full max-w-full overflow-hidden">
        <QCodeLookupToolbar
          shown={result.total}
          total={baseItems.length}
          loading={emsData.apiLoading}
          onReset={results.isFilterActive ? results.resetFilters : undefined}
          ems={ssoMode ? emsData : undefined}
          lastSynced={lastSynced}
          selectedCount={selected.size}
          refreshDisabled={selected.size === 0 && pageItems.length === 0}
          onRefresh={() => void emsData.refreshDetails(selected.size > 0 ? [...selected] : pageItems.map((i) => i.item_code))}
          onExport={() => exportCsv(displayedItems)}
          onExportWithImages={ssoMode ? () => void exportWithImages(displayedItems) : undefined}
          exportingImages={exportingImages}
        />

        <QCodeSearchBox
          list={list}
          onSearch={() => {
            setStockItems(null);
            list.submit(list.draftCodes);
            results.setPage(0);
          }}
          onStockResults={handleStockResults}
          unknownCodes={unknownCodes}
          unknownLabel={ssoMode ? statusLabels.notInEms : t('qcode.notInCatalog')}
          keyword={results.filters.keyword}
          onKeyword={results.setKeyword}
          hasItems={baseItems.length > 0}
        />

        <QCodeResultsSection
          results={results}
          selection={selection}
          actions={rowActions}
          statusByCode={statusByCode}
          ssoMode={ssoMode}
          thumbs={thumbs}
          onThumb={addThumb}
          token={ssoMode ? getToken() : null}
        />

        {selected.size > 0 && (
          <SelectionBar count={selected.size} onClear={() => selection.setSelected(new Set())}>
            {can.registerPurchases && (
              <button
                type="button"
                onClick={() => {
                  addCodesToCart([...selected]);
                  selection.setSelected(new Set());
                }}
                className={selectionButton.primary}
              >
                <ShoppingCart className="w-3.5 h-3.5" /> {t('qcode.results.addToPrep')}
              </button>
            )}
            {can.registerPurchases && (
              <button
                type="button"
                onClick={() => {
                  addCodesToQuote([...selected]);
                  selection.setSelected(new Set());
                }}
                className={selectionButton.secondary}
              >
                <Tag className="w-3.5 h-3.5" /> {t('quoteOnly.addForQuote')}
              </button>
            )}
            {can.editRules && (
              <button type="button" onClick={() => setRuleTarget({ codes: [...selected] })} className={selectionButton.secondary}>
                <Repeat className="w-3.5 h-3.5" /> {t('qcodeDetail.rule.register')}
              </button>
            )}
            {ssoMode && (
              <button
                type="button"
                onClick={openSubstitutes}
                disabled={selected.size > MAX_SUBSTITUTE_CODES}
                title={selected.size > MAX_SUBSTITUTE_CODES ? t('substituteAi.tooMany', { max: MAX_SUBSTITUTE_CODES }) : undefined}
                className={`${selectionButton.secondary} disabled:opacity-50`}
              >
                <Sparkles className="w-3.5 h-3.5" /> {t('substituteAi.open')}
              </button>
            )}
            <button type="button" onClick={() => exportCsv(displayedItems.filter((i) => selected.has(i.item_code)))} className={selectionButton.secondary}>
              <Download className="w-3.5 h-3.5" /> {t('common.export')}
            </button>
          </SelectionBar>
        )}

        {substituteParts && (
          <SubstituteAiDrawer parts={substituteParts} onClose={() => setSubstituteParts(null)} onShowCodes={showSubstituteCodes} />
        )}

        {detailItem && (
          <QCodeDetailDrawer
            item={detailItem}
            onClose={() => openDetail(null)}
            focus={detailFocus.target}
            focusKey={detailFocus.key}
            onEditRule={setRuleTarget}
            onEditName={setNameItem}
            onPreviewImage={setPreviewItem}
            onRefreshItem={ssoMode ? (code) => void emsData.triggerStatusRefresh([code]) : undefined}
            refreshing={refreshStarting || Boolean(refreshJob?.running)}
            status={statusByCode[detailItem.item_code]}
            onStatusUpdated={(st) => setStatusByCode((prev) => ({ ...prev, [st.item]: st }))}
          />
        )}
        {ruleTarget && (
          <RuleDrawer key={(ruleTarget.ruleIds ?? ruleTarget.codes ?? []).join(',')} codes={ruleTarget.codes} ruleIds={ruleTarget.ruleIds} onClose={() => setRuleTarget(null)} />
        )}
        {previewItem && (
          <ImagePreviewModal
            item={previewItem}
            customName={customNames[previewItem.item_code]}
            verdict={verdictFor(previewItem)}
            onClose={() => setPreviewItem(null)}
            position={(() => {
              const idx = pageItems.findIndex((i) => i.item_code === previewItem.item_code);
              return idx >= 0 ? { index: idx, total: pageItems.length } : undefined;
            })()}
            onStep={(delta) => {
              const idx = pageItems.findIndex((i) => i.item_code === previewItem.item_code);
              const next = pageItems[idx + delta];
              if (next) setPreviewItem(next);
            }}
            onProceedRegistration={(target) => {
              setPreviewItem(null);
              openDetail(target);
            }}
          />
        )}
        {nameItem && (
          <CustomNameModal
            item={nameItem}
            currentCustomName={customNames[nameItem.item_code]}
            onClose={() => setNameItem(null)}
            onSave={(code, name) => {
              const previous = customNames[code] ?? '';
              setCustomName(code, name);
              setNameItem(null);
              notify(name ? `Custom name saved for ${code}` : `Custom name removed for ${code}`, { undo: () => setCustomName(code, previous) });
            }}
          />
        )}
      </div>
    </DrawingCompareProvider>
  );
};
