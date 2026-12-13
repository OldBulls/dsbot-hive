/**
 * 通用组件统一出口
 *
 * 业务页面只需要 `import { el, renderPager, ... } from './components/index.js'`。
 */
export { el, frag, clear, labelOf, fmtInt, fmtPercent } from './dom.js';
export { renderPager, pagerModel, scrollToListTop, DEFAULT_PAGE_SIZE_OPTIONS } from './pager.js';
export {
  registerHelp,
  registerHelpBatch,
  hasHelp,
  helpButton,
  openHelpDialog,
  renderTitleWithHelp,
} from './help.js';
export {
  renderCover,
  coverTierOfRatio,
  coverTierOfPlatform,
  coverTierClassOfPlatform,
  coverRatioOf,
  setCoverProfiles,
  DEFAULT_COVER_PROFILES,
} from './cover.js';
export { renderPosterWall, renderPosterCard } from './poster.js';
export {
  renderChip,
  statusChip,
  renderBadge,
  statusText,
  statusTone,
  registerStatusLabels,
  DEFAULT_STATUS_LABELS,
} from './chip.js';
export { showToast } from './toast.js';
export { openDialog, openSheet } from './dialog.js';
export { renderEmpty, renderError, renderSkeleton } from './states.js';
export { createTabBar, DEFAULT_TABS } from './tabbar.js';
export { renderComponentShowcase } from './showcase.js';
