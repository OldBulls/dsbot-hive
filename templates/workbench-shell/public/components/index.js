/**
 * 通用组件统一出口
 */
export { el, svgEl, frag, clear, labelOf, fmtInt, fmtPercent, SVG_NS } from './dom.js';
export { renderPager, pagerModel, scrollToListTop, scrollAnchorIntoView, DEFAULT_PAGE_SIZE_OPTIONS } from './pager.js';
export { registerHelp, registerHelpBatch, hasHelp, helpButton, openHelpDialog, renderTitleWithHelp } from './help.js';
export { renderCover, coverTierOfRatio, coverTierOfPlatform, coverTierClassOfPlatform, coverRatioOf, setCoverProfiles, DEFAULT_COVER_PROFILES } from './cover.js';
export { renderPosterWall, renderPosterCard } from './poster.js';
export { renderChip, statusChip, renderBadge, statusText, statusTone, registerStatusLabels, DEFAULT_STATUS_LABELS, isRedBlockedWork, statusLabelOfWork, complianceLabelOfWork, levelChip } from './chip.js';
export { showToast, hideToast } from './toast.js';
export { openDialog, openSheet, openModalDialog, closeDialogWithAnimation, attachSheetDragToDismiss } from './dialog.js';
export { renderEmpty, renderError, renderSkeleton, makeEmpty } from './states.js';
export { createTabBar, DEFAULT_TABS } from './tabbar.js';
export { renderComponentShowcase } from './showcase.js';
