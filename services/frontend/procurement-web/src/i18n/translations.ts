export type Language = 'en' | 'vi';

// One file per screen or feature in ./locales, English and Vietnamese side by side: add a key to
// both halves of that file. The translate function reads the merged tree below.
import { ops } from './locales/ops';
import { qcodeDetail } from './locales/qcodeDetail';
import { alerts } from './locales/alerts';
import { reasons } from './locales/reasons';
import { items } from './locales/items';
import { saveError } from './locales/saveError';
import { people } from './locales/people';
import { personnel } from './locales/personnel';
import { setup } from './locales/setup';
import { auth } from './locales/auth';
import { ssoDiag } from './locales/ssoDiag';
import { users } from './locales/users';
import { common } from './locales/common';
import { suggestions } from './locales/suggestions';
import { groups } from './locales/groups';
import { importer } from './locales/importer';
import { ruleImport } from './locales/ruleImport';
import { substituteImport } from './locales/substituteImport';
import { assistant } from './locales/assistant';
import { rules } from './locales/rules';
import { quoteOnly } from './locales/quoteOnly';
import { cartImport } from './locales/cartImport';
import { purchasePrep } from './locales/purchasePrep';
import { purchaseReason } from './locales/purchaseReason';
import { reviewPanel } from './locales/reviewPanel';
import { reviewList } from './locales/reviewList';
import { dashboard } from './locales/dashboard';
import { requisitions } from './locales/requisitions';
import { status } from './locales/status';
import { nav } from './locales/nav';
import { hierarchy } from './locales/hierarchy';
import { header } from './locales/header';
import { models } from './locales/models';
import { purchaseForm } from './locales/purchaseForm';
import { compare } from './locales/compare';
import { drawings } from './locales/drawings';
import { qcode } from './locales/qcode';
import { settings } from './locales/settings';
import { grid } from './locales/grid';
import { reviewWidget } from './locales/reviewWidget';
import { footer } from './locales/footer';
import { progress } from './locales/progress';
import { progressDetail } from './locales/progressDetail';
import { leaderSession } from './locales/leaderSession';
import { reviewRules } from './locales/reviewRules';
import { setupChecks } from './locales/setupChecks';
import { qcodeBlocks } from './locales/qcodeBlocks';
import { lecOverview } from './locales/lecOverview';
import { sgMonth } from './locales/sgMonth';
import { sgTargets } from './locales/sgTargets';
import { sourcing } from './locales/sourcing';
import { emNo } from './locales/emNo';
import { mailTest } from './locales/mailTest';
import { emsSync } from './locales/emsSync';
import { poTracking } from './locales/poTracking';
import { ebom } from './locales/ebom';
import { ebomParts } from './locales/ebomParts';
import { ebomProgress } from './locales/ebomProgress';
import { substituteAi } from './locales/substituteAi';

export const translations = {
  en: {
    ops: ops.en,
    qcodeDetail: qcodeDetail.en,
    alerts: alerts.en,
    reasons: reasons.en,
    items: items.en,
    saveError: saveError.en,
    people: people.en,
    personnel: personnel.en,
    setup: setup.en,
    auth: auth.en,
    ssoDiag: ssoDiag.en,
    users: users.en,
    common: common.en,
    suggestions: suggestions.en,
    groups: groups.en,
    importer: importer.en,
    ruleImport: ruleImport.en,
    substituteImport: substituteImport.en,
    assistant: assistant.en,
    rules: rules.en,
    quoteOnly: quoteOnly.en,
    cartImport: cartImport.en,
    purchasePrep: purchasePrep.en,
    purchaseReason: purchaseReason.en,
    reviewPanel: reviewPanel.en,
    reviewList: reviewList.en,
    dashboard: dashboard.en,
    requisitions: requisitions.en,
    status: status.en,
    nav: nav.en,
    hierarchy: hierarchy.en,
    header: header.en,
    models: models.en,
    purchaseForm: purchaseForm.en,
    compare: compare.en,
    drawings: drawings.en,
    qcode: qcode.en,
    settings: settings.en,
    grid: grid.en,
    reviewWidget: reviewWidget.en,
    footer: footer.en,
    progress: progress.en,
    progressDetail: progressDetail.en,
    leaderSession: leaderSession.en,
    reviewRules: reviewRules.en,
    setupChecks: setupChecks.en,
    qcodeBlocks: qcodeBlocks.en,
    lecOverview: lecOverview.en,
    sgMonth: sgMonth.en,
    sgTargets: sgTargets.en,
    sourcing: sourcing.en,
    emNo: emNo.en,
    mailTest: mailTest.en,
    emsSync: emsSync.en,
    poTracking: poTracking.en,
    ebom: ebom.en,
    ebomParts: ebomParts.en,
    ebomProgress: ebomProgress.en,
    substituteAi: substituteAi.en,
  },
  vi: {
    ops: ops.vi,
    qcodeDetail: qcodeDetail.vi,
    alerts: alerts.vi,
    reasons: reasons.vi,
    items: items.vi,
    saveError: saveError.vi,
    people: people.vi,
    personnel: personnel.vi,
    setup: setup.vi,
    auth: auth.vi,
    ssoDiag: ssoDiag.vi,
    users: users.vi,
    common: common.vi,
    suggestions: suggestions.vi,
    groups: groups.vi,
    importer: importer.vi,
    ruleImport: ruleImport.vi,
    substituteImport: substituteImport.vi,
    assistant: assistant.vi,
    rules: rules.vi,
    quoteOnly: quoteOnly.vi,
    cartImport: cartImport.vi,
    purchasePrep: purchasePrep.vi,
    purchaseReason: purchaseReason.vi,
    reviewPanel: reviewPanel.vi,
    reviewList: reviewList.vi,
    dashboard: dashboard.vi,
    requisitions: requisitions.vi,
    status: status.vi,
    nav: nav.vi,
    hierarchy: hierarchy.vi,
    header: header.vi,
    models: models.vi,
    purchaseForm: purchaseForm.vi,
    compare: compare.vi,
    drawings: drawings.vi,
    qcode: qcode.vi,
    settings: settings.vi,
    grid: grid.vi,
    reviewWidget: reviewWidget.vi,
    footer: footer.vi,
    progress: progress.vi,
    progressDetail: progressDetail.vi,
    leaderSession: leaderSession.vi,
    reviewRules: reviewRules.vi,
    setupChecks: setupChecks.vi,
    qcodeBlocks: qcodeBlocks.vi,
    lecOverview: lecOverview.vi,
    sgMonth: sgMonth.vi,
    sgTargets: sgTargets.vi,
    sourcing: sourcing.vi,
    emNo: emNo.vi,
    mailTest: mailTest.vi,
    emsSync: emsSync.vi,
    poTracking: poTracking.vi,
    ebom: ebom.vi,
    ebomParts: ebomParts.vi,
    ebomProgress: ebomProgress.vi,
    substituteAi: substituteAi.vi,
  },
};
