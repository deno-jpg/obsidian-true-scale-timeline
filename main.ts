import { App, ItemView, MarkdownView, Menu, Modal, Notice, Plugin, TFile, WorkspaceLeaf } from 'obsidian';

const VIEW_TYPE = 'true-scale-timeline-view';
const CATEGORY_PRESETS = [
  { name: 'Red', color: '#e45756' },
  { name: 'Orange', color: '#f2a541' },
  { name: 'Yellow', color: '#d9bd3f' },
  { name: 'Green', color: '#54a878' },
  { name: 'Blue', color: '#4e8ed9' },
];
type TimelinePluginSettings = { categoryColors: Record<string, Record<string, string>>; hiddenCategories: Record<string, string[]>; savedViews: SavedTimelineView[]; activeTimeline: string };
type SavedTimelineView = { id: string; name: string; start: number; end: number; timelineGroup?: string; pinnedFiles?: string[] };
type TimelineEvent = { file: TFile; year: number; endYear: number; title: string; pinned: boolean; description: string; imageUrl: string; imagePosition: string; category: string; groups: string[] };
type TimelinePosition = { event: TimelineEvent; x: number };
type Point = { event: TimelineEvent; x: number; members: TimelineEvent[] };
type Frontmatter = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const result: Record<string, string> = {};
  for (const key of Object.keys(value)) {
    const entry: unknown = value[key];
    if (typeof entry === 'string') result[key] = entry;
  }
  return result;
}

function readStringArrayRecord(value: unknown): Record<string, string[]> {
  if (!isRecord(value)) return {};
  const result: Record<string, string[]> = {};
  for (const key of Object.keys(value)) {
    const entry: unknown = value[key];
    if (!Array.isArray(entry)) continue;
    const items: unknown[] = entry as unknown[];
    result[key] = items.filter((item: unknown): item is string => typeof item === 'string');
  }
  return result;
}

function readSavedViews(value: unknown): SavedTimelineView[] {
  if (!Array.isArray(value)) return [];
  const entries: unknown[] = value as unknown[];
  const views: SavedTimelineView[] = [];
  for (const entry of entries) {
    if (!isRecord(entry)
      || typeof entry.id !== 'string' || typeof entry.name !== 'string'
      || typeof entry.start !== 'number' || typeof entry.end !== 'number') continue;
    const view: SavedTimelineView = {
      id: entry.id,
      name: entry.name,
      start: entry.start,
      end: entry.end,
    };
    if (typeof entry.timelineGroup === 'string') view.timelineGroup = entry.timelineGroup;
    if (Array.isArray(entry.pinnedFiles)) {
      const paths: unknown[] = entry.pinnedFiles as unknown[];
      view.pinnedFiles = paths.filter((path: unknown): path is string => typeof path === 'string');
    }
    views.push(view);
  }
  return views;
}

const TIMELINE_PROPERTY_KEYS: Record<string, string> = {
  year: 'timeline-year',
  endYear: 'timeline-end-year',
  title: 'timeline-title',
  pinned: 'timeline-pinned',
  description: 'timeline-description',
  imageUrl: 'timeline-image',
  imagePosition: 'timeline-image-position',
  category: 'timeline-category',
  groups: 'timeline-groups',
};

function getTimelineFrontmatter(frontmatter: Frontmatter): Frontmatter {
  const legacy = isRecord(frontmatter.timeline) ? frontmatter.timeline : {};
  const timeline: Frontmatter = { ...legacy };
  for (const field of Object.keys(TIMELINE_PROPERTY_KEYS)) {
    const property = TIMELINE_PROPERTY_KEYS[field];
    if (property && Object.prototype.hasOwnProperty.call(frontmatter, property)) timeline[field] = frontmatter[property];
  }
  if (!Object.prototype.hasOwnProperty.call(timeline, 'imageUrl') && Object.prototype.hasOwnProperty.call(legacy, 'image')) {
    timeline.imageUrl = legacy.image;
  }
  return timeline;
}

function parseImagePosition(value: unknown): string {
  if (typeof value !== 'string') return '50% 50%';
  const match = value.trim().match(/^(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%$/);
  if (!match) return '50% 50%';
  const x = Math.min(100, Math.max(0, Number(match[1])));
  const y = Math.min(100, Math.max(0, Number(match[2])));
  return `${x}% ${y}%`;
}

function writeTimelineFrontmatter(frontmatter: Frontmatter, updates: Frontmatter): void {
  const timeline = { ...getTimelineFrontmatter(frontmatter), ...updates };
  for (const field of Object.keys(TIMELINE_PROPERTY_KEYS)) {
    const property = TIMELINE_PROPERTY_KEYS[field];
    if (property && Object.prototype.hasOwnProperty.call(timeline, field)) frontmatter[property] = timeline[field];
  }
  delete frontmatter.timeline;
}

export default class TrueScaleTimelinePlugin extends Plugin {
  settings: TimelinePluginSettings = { categoryColors: {}, hiddenCategories: {}, savedViews: [], activeTimeline: 'Main' };
  async onload() {
    const loadedData: unknown = await this.loadData();
    const saved = isRecord(loadedData) ? loadedData : {};
    const storedColors = isRecord(saved.categoryColors) ? saved.categoryColors : {};
    const alreadyScoped = Object.values(storedColors).every(isRecord);
    const categoryColors: Record<string, Record<string, string>> = {};
    if (alreadyScoped) {
      for (const timeline of Object.keys(storedColors)) categoryColors[timeline] = readStringRecord(storedColors[timeline]);
    } else {
      categoryColors.Main = readStringRecord(storedColors);
    }
    this.settings = {
      categoryColors,
      hiddenCategories: readStringArrayRecord(saved.hiddenCategories),
      savedViews: readSavedViews(saved.savedViews),
      activeTimeline: typeof saved.activeTimeline === 'string' && saved.activeTimeline ? saved.activeTimeline : 'Main',
    };
    this.registerView(VIEW_TYPE, (leaf) => new TimelineView(leaf, this));
    this.addRibbonIcon('clock-3', 'Open true scale timeline', () => this.activateView());
    this.registerHoverLinkSource('true-scale-timeline', { display: 'True Scale Timeline', defaultMod: true });
    this.addCommand({ id: 'open', name: 'Open timeline', callback: () => { void this.activateView(); } });
    this.addCommand({ id: 'add-current-note', name: 'Add current note to timeline', callback: () => { void this.addCurrentNote(); } });
  }

  onunload() { this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach((leaf) => leaf.detach()); }

  async activateView() {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (leaf && this.isInSideDock(leaf)) {
      const dockedLeaf = leaf;
      leaf = await this.app.workspace.duplicateLeaf(dockedLeaf, 'tab');
      dockedLeaf.detach();
    } else if (!leaf) {
      leaf = this.app.workspace.getLeaf('tab');
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
  }

  private isInSideDock(leaf: WorkspaceLeaf): boolean {
    let parent: unknown = leaf.parent;
    while (parent && typeof parent === 'object') {
      if (parent === this.app.workspace.leftSplit || parent === this.app.workspace.rightSplit) return true;
      parent = (parent as { parent?: unknown }).parent;
    }
    return false;
  }

  getCategoryColor(timeline: string, category: string): string {
    const saved = this.settings.categoryColors[timeline]?.[category];
    if (saved) return saved;
    let hash = 0;
    const seed = `${timeline}:${category}`;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
    return CATEGORY_PRESETS[(hash >>> 0) % CATEGORY_PRESETS.length].color;
  }

  async setCategoryColor(timeline: string, category: string, color: string) {
    this.settings.categoryColors[timeline] ??= {};
    this.settings.categoryColors[timeline][category] = color;
    await this.saveData(this.settings);
  }

  isCategoryHidden(timeline: string, category: string): boolean {
    return this.settings.hiddenCategories[timeline]?.includes(category) ?? false;
  }

  async setCategoryHidden(timeline: string, category: string, hidden: boolean) {
    const hiddenCategories = new Set(this.settings.hiddenCategories[timeline] ?? []);
    if (hidden) hiddenCategories.add(category);
    else hiddenCategories.delete(category);
    this.settings.hiddenCategories[timeline] = [...hiddenCategories];
    await this.saveData(this.settings);
  }

  async addSavedView(name: string, start: number, end: number, timelineGroup: string, pinnedFiles: string[]) {
    this.settings.savedViews.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, name, start, end, timelineGroup, pinnedFiles });
    await this.saveData(this.settings);
  }

  async deleteSavedView(id: string) {
    this.settings.savedViews = this.settings.savedViews.filter((view) => view.id !== id);
    await this.saveData(this.settings);
  }

  async addCurrentNote() {
    const file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file;
    if (!file) { new Notice('Open a note first.'); return; }
    const year = new Date().getFullYear();
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const frontmatter: unknown = fm;
      if (!isRecord(frontmatter)) return;
      const entry = getTimelineFrontmatter(frontmatter);
      writeTimelineFrontmatter(frontmatter, { year: entry.year ?? year, title: entry.title ?? file.basename });
    });
    new Notice(`Added “${file.basename}” to the timeline at ${year}.`);
    await this.activateView();
  }
}

class TimelineView extends ItemView {
  plugin: TrueScaleTimelinePlugin;
  canvas!: HTMLCanvasElement;
  context!: CanvasRenderingContext2D;
  labels!: HTMLDivElement;
  axisLabel!: HTMLDivElement;
  timelineMenuButton!: HTMLButtonElement;
  allEvents: TimelineEvent[] = [];
  events: TimelineEvent[] = [];
  get visibleEvents(): TimelineEvent[] {
    return this.events.filter((event) => !event.category || !this.plugin.isCategoryHidden(this.activeTimeline, event.category));
  }
  activeTimeline = 'Main';
  start = -14_000_000_000;
  end = 2030;
  points: Point[] = [];
  drag: { x: number; start: number; end: number } | null = null;
  resizeObserver!: ResizeObserver;
  hasAutoFit = false;
  searchInput!: HTMLInputElement;
  resultStatus!: HTMLSpanElement;
  searchResults: TimelineEvent[] = [];
  searchIndex = -1;
  selectedEventPath: string | null = null;
  categoryPanel!: HTMLDivElement;
  categoriesButton!: HTMLButtonElement;
  savedViewsPanel!: HTMLDivElement;
  savedViewsButton!: HTMLButtonElement;
  touchPointers = new Map<number, { x: number; y: number }>();
  touchGesture: { mode: 'pan' | 'pinch'; start: number; end: number; anchorX: number; distance: number } | null = null;
  touchGestureMoved = false;
  touchStartOnCanvas = false;
  suppressTouchClickUntil = 0;
  lastPreviewPath: string | null = null;
  constructor(leaf: WorkspaceLeaf, plugin: TrueScaleTimelinePlugin) { super(leaf); this.plugin = plugin; }
  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return 'True Scale Timeline'; }
  getIcon() { return 'clock-3'; }

  async onOpen() {
    this.activeTimeline = this.plugin.settings.activeTimeline || 'Main';
    const root = this.containerEl.children[1] as HTMLElement;
    root.empty(); root.addClass('tst-view');
    const toolbar = root.createDiv({ cls: 'tst-toolbar' });
    this.timelineMenuButton = toolbar.createEl('button', { cls: 'tst-timeline-menu', text: `Timeline: ${this.activeTimeline} ▾`, attr: { 'aria-label': `Select timeline. Current timeline: ${this.activeTimeline}` } });
    this.timelineMenuButton.onclick = (ev) => this.showTimelineMenu(ev);
    const fit = toolbar.createEl('button', { text: 'Fit all' }); fit.onclick = () => this.fitAll();
    const now = toolbar.createEl('button', { text: 'Present' }); now.onclick = () => this.goPresent();
    this.categoriesButton = toolbar.createEl('button', { text: 'Categories', attr: { 'aria-expanded': 'false' } });
    this.categoriesButton.onclick = () => {
      this.categoryPanel.hidden = !this.categoryPanel.hidden;
      this.categoriesButton.setAttr('aria-expanded', String(!this.categoryPanel.hidden));
    };
    const saveViewButton = toolbar.createEl('button', { text: 'Save view' });
    saveViewButton.onclick = () => new SaveViewModal(this.app, (name) => {
      const pinnedFiles = this.events.filter((event) => event.pinned).map((event) => event.file.path);
      void this.plugin.addSavedView(name, this.start, this.end, this.activeTimeline, pinnedFiles).then(() => this.renderSavedViews());
    }).open();
    this.savedViewsButton = toolbar.createEl('button', { text: 'Saved views', attr: { 'aria-expanded': 'false' } });
    this.savedViewsButton.onclick = () => {
      this.savedViewsPanel.hidden = !this.savedViewsPanel.hidden;
      this.savedViewsButton.setAttr('aria-expanded', String(!this.savedViewsPanel.hidden));
    };
    const eventSearch = toolbar.createDiv({ cls: 'tst-search-group' });
    this.searchInput = eventSearch.createEl('input', { attr: { type: 'search', placeholder: 'Find event…', 'aria-label': 'Find events by name or description' } });
    this.searchInput.addEventListener('input', () => this.updateSearch());
    this.searchInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); this.stepSearch(ev.shiftKey ? -1 : 1); } });
    const previous = eventSearch.createEl('button', { text: '↑', attr: { 'aria-label': 'Previous matching event', title: 'Previous matching event' } }); previous.onclick = () => this.stepSearch(-1);
    const next = eventSearch.createEl('button', { text: '↓', attr: { 'aria-label': 'Next matching event', title: 'Next matching event' } }); next.onclick = () => this.stepSearch(1);
    this.resultStatus = eventSearch.createEl('span', { cls: 'tst-search-status' });
    const yearSearch = toolbar.createDiv({ cls: 'tst-search-group tst-year-search' });
    const yearInput = yearSearch.createEl('input', { attr: { type: 'search', placeholder: 'Go to year…', 'aria-label': 'Go to a year' } });
    yearInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); this.jumpToYear(yearInput.value); } });
    const jump = yearSearch.createEl('button', { text: 'Go' }); jump.onclick = () => this.jumpToYear(yearInput.value);
    this.categoryPanel = root.createDiv({ cls: 'tst-category-panel' }); this.categoryPanel.hidden = true;
    this.savedViewsPanel = root.createDiv({ cls: 'tst-saved-views-panel' }); this.savedViewsPanel.hidden = true;
    const stage = root.createDiv({ cls: 'tst-stage' });
    this.canvas = stage.createEl('canvas'); this.context = this.canvas.getContext('2d')!;
    this.canvas.tabIndex = 0;
    this.labels = stage.createDiv({ cls: 'tst-labels' });
    this.axisLabel = root.createDiv({ cls: 'tst-axis-label' });
    stage.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      let horizontalDelta = ev.deltaX;
      let verticalDelta = ev.deltaY;
      if (ev.shiftKey && horizontalDelta === 0) { horizontalDelta = verticalDelta; verticalDelta = 0; }
      if (horizontalDelta !== 0) this.pan(horizontalDelta);
      if (verticalDelta !== 0) {
        const stageX = ev.clientX - stage.getBoundingClientRect().left;
        this.zoom(verticalDelta, stageX);
      }
    }, { passive: false });
    stage.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'touch') { this.beginTouchGesture(ev); return; }
      if (ev.target !== this.canvas || ev.button !== 0) return;
      this.canvas.focus({ preventScroll: true });
      this.drag = { x: ev.clientX, start: this.start, end: this.end };
      stage.setPointerCapture(ev.pointerId);
    });
    stage.addEventListener('pointermove', (ev) => {
      if (ev.pointerType === 'touch' && this.touchPointers.has(ev.pointerId)) { this.moveTouchGesture(ev); return; }
      if (!this.drag && ev.pointerType !== 'touch') this.previewEventAtPointer(ev);
      if (this.drag) {
        const span = this.drag.end - this.drag.start;
        const shift = (ev.clientX - this.drag.x) / this.canvas.clientWidth * span;
        this.start = this.drag.start - shift; this.end = this.drag.end - shift; this.render();
      }
    });
    stage.addEventListener('pointerup', (ev) => {
      if (ev.pointerType === 'touch') { this.endTouchGesture(ev, false); return; }
      if (ev.button !== 0) return;
      if (this.drag && Math.abs(ev.clientX - this.drag.x) < 4) this.selectAt(ev.clientX - stage.getBoundingClientRect().left);
      this.drag = null;
    });
    stage.addEventListener('pointercancel', (ev) => { if (ev.pointerType === 'touch') this.endTouchGesture(ev, true); this.drag = null; });
    stage.addEventListener('pointerleave', () => { this.lastPreviewPath = null; });
    this.canvas.addEventListener('contextmenu', (ev) => {
      const rect = this.canvas.getBoundingClientRect(); const x = ev.clientX - rect.left;
      const nearest = this.points.reduce<Point | null>((best, p) => !best || Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best, null);
      if (nearest && Math.abs(nearest.x - x) <= 18) { ev.preventDefault(); this.showEventMenu(nearest.event, ev); }
    });
    this.canvas.addEventListener('keydown', (ev) => this.handleTimelineKey(ev));
    this.resizeObserver = new ResizeObserver(() => this.render()); this.resizeObserver.observe(stage);
    const refresh = () => this.refreshEvents();
    this.registerEvent(this.plugin.app.metadataCache.on('changed', refresh));
    this.registerEvent(this.plugin.app.vault.on('delete', refresh));
    this.registerEvent(this.plugin.app.vault.on('rename', refresh));
    this.refreshEvents();
  }
  async onClose() { this.resizeObserver?.disconnect(); }

  refreshEvents() {
    const events: TimelineEvent[] = [];
    for (const file of this.plugin.app.vault.getMarkdownFiles()) {
      const cachedFrontmatter: unknown = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;
      if (!isRecord(cachedFrontmatter)) continue;
      const raw = getTimelineFrontmatter(cachedFrontmatter);
      if (!Object.prototype.hasOwnProperty.call(raw, 'year') && !Object.prototype.hasOwnProperty.call(raw, 'date')) continue;
      const year = Number(raw.year ?? raw.date);
      if (!Number.isFinite(year)) continue;
      const endYear = Number(raw.endYear ?? year);
      const rawGroups = raw.groups ?? (raw.group ? [raw.group] : []);
      const groupValues: unknown[] = Array.isArray(rawGroups) ? rawGroups as unknown[] : [rawGroups];
      const groups = groupValues.map((group: unknown) => String(group).trim()).filter(Boolean);
      const eventGroups = [...new Set(groups.length ? groups : ['Main'])];
      events.push({ file, year, endYear: Number.isFinite(endYear) ? Math.max(year, endYear) : year, title: String(raw.title ?? file.basename), pinned: raw.pinned === true || String(raw.pinned).toLowerCase() === 'true', description: String(raw.description ?? ''), imageUrl: String(raw.imageUrl ?? raw.image ?? ''), imagePosition: parseImagePosition(raw.imagePosition), category: String(raw.category ?? '').trim(), groups: eventGroups });
    }
    this.allEvents = events.sort((a, b) => a.year - b.year);
    const timelineNames = [...new Set(['Main', ...this.allEvents.flatMap((event) => event.groups)])].sort((a, b) => a === 'Main' ? -1 : b === 'Main' ? 1 : a.localeCompare(b));
    if (!timelineNames.includes(this.activeTimeline)) this.activeTimeline = 'Main';
    this.timelineMenuButton.setText(`Timeline: ${this.activeTimeline} ▾`);
    this.timelineMenuButton.setAttr('aria-label', `Select timeline. Current timeline: ${this.activeTimeline}`);
    this.events = this.allEvents.filter((event) => event.groups.includes(this.activeTimeline));
    if (this.selectedEventPath && !this.visibleEvents.some((event) => event.file.path === this.selectedEventPath)) this.selectedEventPath = null;
    this.renderCategoryList();
    this.renderSavedViews();
    if (!this.hasAutoFit && this.events.length) { this.fitAll(); this.hasAutoFit = true; }
    else this.render();
  }

  async selectTimeline(name: string) {
    if (name === this.activeTimeline) return;
    this.activeTimeline = name;
    this.plugin.settings.activeTimeline = name;
    await this.plugin.saveData(this.plugin.settings);
    this.selectedEventPath = null;
    this.timelineMenuButton.setText(`Timeline: ${name} ▾`);
    this.timelineMenuButton.setAttr('aria-label', `Select timeline. Current timeline: ${name}`);
    this.events = this.allEvents.filter((event) => event.groups.includes(name));
    this.searchInput.value = ''; this.searchResults = []; this.searchIndex = -1; this.resultStatus.setText('');
    this.renderCategoryList(); this.renderSavedViews(); this.fitAll();
  }

  showTimelineMenu(ev: MouseEvent) {
    const names = [...new Set(['Main', ...this.allEvents.flatMap((event) => event.groups)])]
      .sort((a, b) => a === 'Main' ? -1 : b === 'Main' ? 1 : a.localeCompare(b));
    const menu = new Menu();
    for (const name of names) {
      menu.addItem((item) => item.setTitle(name).setChecked(name === this.activeTimeline).onClick(() => { void this.selectTimeline(name); }));
    }
    menu.showAtMouseEvent(ev);
  }

  renderCategoryList() {
    if (!this.categoryPanel) return;
    this.categoryPanel.empty();
    this.categoryPanel.createEl('strong', { cls: 'tst-panel-heading', text: 'Categories' });
    const categories = [...new Set(this.events.map((event) => event.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (!categories.length) {
      this.categoryPanel.createDiv({ cls: 'tst-category-empty', text: 'Add a category to an event using timeline.category in its note frontmatter.' });
      return;
    }
    for (const category of categories) {
      const color = this.plugin.getCategoryColor(this.activeTimeline, category);
      const row = this.categoryPanel.createDiv({ cls: 'tst-category-row' });
      const toggle = row.createEl('input', { cls: 'tst-category-toggle', attr: { type: 'checkbox', 'aria-label': `Show events in ${category}` } });
      toggle.checked = !this.plugin.isCategoryHidden(this.activeTimeline, category);
      toggle.onchange = () => {
        const hidden = !toggle.checked;
        void this.plugin.setCategoryHidden(this.activeTimeline, category, hidden).then(() => {
          if (hidden && this.events.find((event) => event.file.path === this.selectedEventPath)?.category === category) this.selectedEventPath = null;
          if (this.searchInput.value.trim()) this.updateSearch(false);
          else this.render();
        });
      };
      row.createEl('strong', { cls: 'tst-category-name', text: category });
      const presets = row.createDiv({ cls: 'tst-category-presets' });
      for (const preset of CATEGORY_PRESETS) {
        const swatch = presets.createEl('button', { cls: 'tst-color-swatch', attr: { type: 'button', title: preset.name, 'aria-label': `Set ${category} color to ${preset.name}` } });
        swatch.style.backgroundColor = preset.color;
        if (color.toLowerCase() === preset.color) swatch.addClass('is-selected');
        swatch.onclick = () => {
          void this.plugin.setCategoryColor(this.activeTimeline, category, preset.color).then(() => { this.renderCategoryList(); this.render(); });
        };
      }
      const custom = row.createEl('input', { cls: 'tst-custom-color', attr: { type: 'color', title: `Choose a custom color for ${category}`, 'aria-label': `Choose a custom color for ${category}` } });
      custom.value = color;
      custom.oninput = () => { this.plugin.settings.categoryColors[this.activeTimeline] ??= {}; this.plugin.settings.categoryColors[this.activeTimeline][category] = custom.value; this.render(); };
      custom.onchange = () => { void this.plugin.setCategoryColor(this.activeTimeline, category, custom.value); };
    }
  }

  renderSavedViews() {
    if (!this.savedViewsPanel) return;
    this.savedViewsPanel.empty();
    this.savedViewsPanel.createEl('strong', { cls: 'tst-panel-heading', text: 'Saved views' });
    const views = this.plugin.settings.savedViews.filter((view) => (view.timelineGroup ?? 'Main') === this.activeTimeline);
    if (!views.length) {
      this.savedViewsPanel.createDiv({ cls: 'tst-category-empty', text: 'No saved views yet. Use “Save view” to bookmark the current range and zoom.' });
      return;
    }
    for (const view of views) {
      const row = this.savedViewsPanel.createDiv({ cls: 'tst-saved-view-row' });
      const open = row.createEl('button', { cls: 'tst-saved-view-open' });
      open.createEl('strong', { text: view.name });
      open.createEl('span', { text: `${formatYear(view.start)} — ${formatYear(view.end)}` });
      open.onclick = () => { void this.loadSavedView(view); };
      const remove = row.createEl('button', { cls: 'tst-saved-view-delete', text: '×', attr: { title: `Delete ${view.name}`, 'aria-label': `Delete saved view ${view.name}` } });
      remove.onclick = (ev) => {
        ev.stopPropagation();
        new ConfirmDeleteViewModal(this.app, view.name, async () => {
          await this.plugin.deleteSavedView(view.id);
          this.renderSavedViews();
        }).open();
      };
    }
  }

  async loadSavedView(view: SavedTimelineView) {
    const targetTimeline = view.timelineGroup ?? 'Main';
    this.activeTimeline = targetTimeline;
    this.plugin.settings.activeTimeline = targetTimeline;
    this.timelineMenuButton.setText(`Timeline: ${targetTimeline} ▾`);
    this.timelineMenuButton.setAttr('aria-label', `Select timeline. Current timeline: ${targetTimeline}`);
    this.events = this.allEvents.filter((event) => event.groups.includes(targetTimeline));
    if (Array.isArray(view.pinnedFiles)) {
      const pinned = new Set(view.pinnedFiles);
      const updates = this.events.filter((event) => event.pinned !== pinned.has(event.file.path));
      await Promise.all(updates.map((event) => this.plugin.app.fileManager.processFrontMatter(event.file, (fm) => {
        const frontmatter: unknown = fm;
        if (!isRecord(frontmatter)) return;
        writeTimelineFrontmatter(frontmatter, { pinned: pinned.has(event.file.path) });
      })));
    }
    this.start = view.start; this.end = view.end; this.savedViewsPanel.hidden = true;
    await this.plugin.saveData(this.plugin.settings);
    this.savedViewsButton.setAttr('aria-expanded', 'false'); this.refreshEvents();
  }

  fitAll() {
    const events = this.visibleEvents;
    if (!events.length) { this.start = -14_000_000_000; this.end = 2030; }
    else { const lo = Math.min(...events.map((e) => e.year)); const hi = Math.max(...events.map((e) => e.endYear)); const span = Math.max(1, hi - lo); this.start = lo - span * .08; this.end = hi + span * .08; }
    this.render();
  }
  goPresent() { const span = this.end - this.start; this.end = 2030 + span * .015; this.start = this.end - span; this.render(); }
  zoom(delta: number, pixel: number) {
    const width = Math.max(1, this.canvas.clientWidth); const ratio = Math.min(1, Math.max(0, pixel / width)); const anchor = this.start + (this.end - this.start) * ratio;
    const factor = Math.exp(Math.max(-3, Math.min(3, delta * .0015))); const span = Math.max(1e-7, Math.min(1e18, (this.end - this.start) * factor));
    this.start = anchor - span * ratio; this.end = this.start + span; this.render();
  }
  pan(deltaPixels: number) {
    const shift = (this.end - this.start) * deltaPixels / Math.max(1, this.canvas.clientWidth);
    this.start += shift; this.end += shift; this.render();
  }

  render() {
    if (!this.context || !this.canvas) return;
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight), dpr = window.devicePixelRatio || 1;
    this.canvas.width = w * dpr; this.canvas.height = h * dpr; this.context.setTransform(dpr, 0, 0, dpr, 0, 0);
    const ctx = this.context; ctx.clearRect(0, 0, w, h);
    const mid = h * .68; const span = this.end - this.start; const xOf = (year: number) => (year - this.start) / span * w;
    const css = getComputedStyle(this.containerEl); const muted = css.getPropertyValue('--text-muted').trim() || '#888'; const accent = css.getPropertyValue('--interactive-accent').trim() || '#7c6cff';
    ctx.strokeStyle = muted; ctx.globalAlpha = .55; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke(); ctx.globalAlpha = 1;
    this.drawTicks(ctx, w, mid, muted);
    this.labels.empty(); this.points = [];
    const visible = this.visibleEvents.filter((e) => e.endYear >= this.start && e.year <= this.end);
    const xpoints: TimelinePosition[] = visible.map((event) => ({ event, x: xOf((event.year + event.endYear) / 2) }));
    // Draw interval events as a bounded band on the true time axis; exact-date events stay point markers.
    for (const event of visible) {
      if (event.endYear <= event.year) continue;
      const x1 = xOf(event.year), x2 = xOf(event.endYear);
      const color = event.category ? this.plugin.getCategoryColor(this.activeTimeline, event.category) : accent;
      ctx.fillStyle = color; ctx.globalAlpha = .24;
      ctx.fillRect(x1, mid - 5, x2 - x1, 10);
      ctx.globalAlpha = .9; ctx.strokeStyle = color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x1, mid - 8); ctx.lineTo(x1, mid + 8); ctx.moveTo(x2, mid - 8); ctx.lineTo(x2, mid + 8); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const groups: TimelinePosition[][] = [];
    for (const p of xpoints) { const g = groups[groups.length - 1]; if (g && p.x - g[g.length - 1].x < 10) g.push(p); else groups.push([p]); }
    for (const group of groups) {
      const x = group.reduce((s, p) => s + p.x, 0) / group.length;
      if (group.length > 1) {
        ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(x, mid, Math.min(13, 6 + Math.log2(group.length)), 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(group.length), x, mid);
        this.points.push({ event: group[0].event, x, members: group.map((p) => p.event) });
        // Pinned events remain individually visible even when their markers share a cluster.
        let stackOffset = 0;
        for (const p of group.filter((point) => point.event.pinned || point.event.file.path === this.selectedEventPath)) {
          const color = p.event.category ? this.plugin.getCategoryColor(this.activeTimeline, p.event.category) : accent;
          ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p.x, mid); ctx.lineTo(p.x, mid - 22); ctx.stroke();
          if (p.event.file.path === this.selectedEventPath) { ctx.beginPath(); ctx.arc(p.x, mid, 10, 0, Math.PI * 2); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke(); }
          ctx.fillStyle = color; ctx.beginPath(); ctx.arc(p.x, mid, 5, 0, Math.PI * 2); ctx.fill();
          const card = this.createCard(p.event, p.x, mid, stackOffset);
          stackOffset += card.offsetHeight + 4;
        }
      } else {
        const p = group[0]; this.points.push({ ...p, members: [p.event] });
        const px = p.x, color = p.event.category ? this.plugin.getCategoryColor(this.activeTimeline, p.event.category) : accent;
        ctx.strokeStyle = p.event.category || p.event.pinned ? color : muted; ctx.lineWidth = p.event.pinned ? 2 : 1; ctx.beginPath(); ctx.moveTo(px, mid); ctx.lineTo(px, mid - 22); ctx.stroke();
        if (p.event.file.path === this.selectedEventPath) { ctx.beginPath(); ctx.arc(px, mid, 10, 0, Math.PI * 2); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke(); }
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(px, mid, p.event.pinned ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
        if (p.event.pinned || p.event.file.path === this.selectedEventPath || span < 100_000) this.createCard(p.event, px, mid);
      }
    }
    this.axisLabel.setText(`${formatYear(this.start)}  —  ${formatYear(this.end)}  ·  ${visible.length} event${visible.length === 1 ? '' : 's'} in view`);
    if (!this.events.length) this.axisLabel.setText('No events yet. Add timeline properties to notes, then choose Fit all.');
    else if (!this.visibleEvents.length) this.axisLabel.setText('All categorized events are hidden. Turn on a category to show events.');
  }

  drawTicks(ctx: CanvasRenderingContext2D, w: number, mid: number, color: string) {
    const span = this.end - this.start;
    const targetCount = Math.max(1, Math.floor(w / 140));
    const raw = span / targetCount;
    const power = Math.pow(10, Math.floor(Math.log10(raw)));
    const normalized = raw / power;
    const niceStep = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
    const step = niceStep * power;
    // Keep one full tick interval prepared beyond each viewport edge so panning
    // brings labels into view smoothly instead of creating them at the boundary.
    const first = Math.floor(this.start / step) * step - step;
    const last = Math.ceil(this.end / step) * step + step;
    ctx.font = '11px sans-serif'; ctx.fillStyle = color; ctx.strokeStyle = color; ctx.globalAlpha = .5; ctx.lineWidth = 1;
    for (let year = first, count = 0; year <= last && count < targetCount + 6; year += step, count++) {
      const x = (year - this.start) / span * w;
      ctx.beginPath(); ctx.moveTo(x, mid - 5); ctx.lineTo(x, mid + 6); ctx.stroke();
      ctx.globalAlpha = .85; ctx.textAlign = 'center'; ctx.fillText(formatYear(year), x, mid + 23); ctx.globalAlpha = .5;
    }
    ctx.globalAlpha = 1;
  }
  createCard(event: TimelineEvent, x: number, mid: number, stackOffset = 0): HTMLDivElement {
    const card = this.labels.createDiv({ cls: 'tst-card' });
    if (event.file.path === this.selectedEventPath) card.addClass('is-selected');
    card.style.left = `${x}px`;
    // Anchor the card's bottom to its stem so variable image/description height cannot cover the axis.
    card.style.bottom = `${Math.max(0, this.canvas.clientHeight - (mid - 22)) + stackOffset}px`;
    if (event.category) card.style.borderColor = this.plugin.getCategoryColor(this.activeTimeline, event.category);
    card.setAttr('role', 'button'); card.setAttr('tabindex', '0'); card.setAttr('aria-label', `Open note ${event.title}`);
    const imageSource = this.resolveImageSource(event);
    if (imageSource) {
      const image = card.createEl('img', { cls: 'tst-card-image', attr: { src: imageSource, alt: '' } });
      image.style.objectPosition = event.imagePosition;
      image.onerror = () => image.remove();
    }
    card.createEl('strong', { text: event.title });
    card.createEl('div', { cls: 'tst-date', text: formatYear(event.year) + (event.endYear !== event.year ? ` – ${formatYear(event.endYear)}` : '') });
    if (event.description) card.createEl('div', { cls: 'tst-description', text: event.description });
    const open = (ev?: MouseEvent) => {
      if (Date.now() < this.suppressTouchClickUntil) { ev?.preventDefault(); ev?.stopPropagation(); return; }
      void this.plugin.app.workspace.getLeaf('tab').openFile(event.file);
    };
    card.addEventListener('mouseenter', (ev) => this.requestNotePreview(event, card, ev));
    card.addEventListener('mouseleave', () => { if (this.lastPreviewPath === event.file.path) this.lastPreviewPath = null; });
    card.onclick = open; card.onkeydown = (ev) => { if (ev.target === card && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); open(); } };
    card.oncontextmenu = (ev) => { ev.preventDefault(); ev.stopPropagation(); this.showEventMenu(event, ev); };
    return card;
  }
  private previewEventAtPointer(ev: PointerEvent): void {
    if (!ev.metaKey && !ev.ctrlKey) { this.lastPreviewPath = null; return; }
    const rect = this.canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const nearest = this.points.reduce<Point | null>((best, point) =>
      !best || Math.abs(point.x - x) < Math.abs(best.x - x) ? point : best, null);
    if (!nearest || Math.abs(nearest.x - x) > 18) { this.lastPreviewPath = null; return; }
    this.requestNotePreview(nearest.event, this.canvas, ev);
  }

  private requestNotePreview(event: TimelineEvent, targetEl: HTMLElement, ev: MouseEvent): void {
    if (!ev.metaKey && !ev.ctrlKey) { this.lastPreviewPath = null; return; }
    if (this.lastPreviewPath === event.file.path) return;
    this.lastPreviewPath = event.file.path;
    this.app.workspace.trigger('hover-link', {
      event: ev,
      source: 'true-scale-timeline',
      hoverParent: this.leaf,
      targetEl,
      linktext: event.file.path,
      sourcePath: event.file.path,
    });
  }

  private resolveImageSource(event: TimelineEvent): string {
    let source = event.imageUrl.trim();
    if (!source) return '';

    const wikilink = source.match(/^!?\[\[([\s\S]+?)\]\]$/);
    if (wikilink) source = (wikilink[1] ?? '').split('|', 1)[0].trim();
    if (/^(https?:|data:image\/)/i.test(source)) return source;

    const linkedFile = this.app.metadataCache.getFirstLinkpathDest(source, event.file.path);
    const abstractFile = linkedFile ?? this.app.vault.getAbstractFileByPath(source);
    return abstractFile instanceof TFile ? this.app.vault.getResourcePath(abstractFile) : '';
  }

  selectAt(x: number) {
    const nearest = this.points.reduce<Point | null>((best, p) => !best || Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best, null);
    if (!nearest || Math.abs(nearest.x - x) > 18) return;
    if (nearest.members.length > 1) { const lo = Math.min(...nearest.members.map((e) => e.year)); const hi = Math.max(...nearest.members.map((e) => e.endYear)); const center = (lo + hi) / 2; const newSpan = Math.max(1, Math.min((this.end - this.start) / 10, Math.max(1, hi - lo) * 8)); this.start = center - newSpan / 2; this.end = center + newSpan / 2; this.render(); }
    else void this.plugin.app.workspace.getLeaf(false).openFile(nearest.event.file);
  }

  updateSearch(focusFirst = true) {
    const query = this.searchInput.value.trim().toLocaleLowerCase();
    const selectedPath = this.searchResults[this.searchIndex]?.file.path;
    this.searchResults = query ? this.visibleEvents.filter((event) => `${event.title}\n${event.description}`.toLocaleLowerCase().includes(query)) : [];
    this.searchIndex = selectedPath ? this.searchResults.findIndex((event) => event.file.path === selectedPath) : -1;
    if (focusFirst && this.searchIndex < 0 && this.searchResults.length) this.searchIndex = 0;
    this.resultStatus.setText(query ? `${this.searchIndex >= 0 ? this.searchIndex + 1 : 0}/${this.searchResults.length}` : '');
    if (focusFirst && this.searchIndex >= 0) this.focusEvent(this.searchResults[this.searchIndex]);
    else this.render();
  }
  stepSearch(direction: number) {
    if (!this.searchResults.length) { this.updateSearch(); return; }
    this.searchIndex = (this.searchIndex + direction + this.searchResults.length) % this.searchResults.length;
    this.resultStatus.setText(`${this.searchIndex + 1}/${this.searchResults.length}`);
    this.focusEvent(this.searchResults[this.searchIndex]);
  }
  focusEvent(event: TimelineEvent) {
    this.selectedEventPath = event.file.path;
    const span = this.end - this.start; const center = (event.year + event.endYear) / 2;
    this.start = center - span / 2; this.end = center + span / 2; this.render();
  }
  jumpToYear(value: string) {
    const year = parseYear(value);
    if (year === null) { new Notice('Enter a year such as 2024, 3500 BC, or 12000 AD.'); return; }
    const span = this.end - this.start; this.start = year - span / 2; this.end = year + span / 2; this.render();
  }
  showEventMenu(event: TimelineEvent, ev: MouseEvent) {
    new Menu().addItem((item) => item.setTitle(event.pinned ? 'Unpin event' : 'Pin event').setIcon(event.pinned ? 'pin-off' : 'pin').onClick(() => { void this.togglePin(event); })).showAtMouseEvent(ev);
  }
  async togglePin(event: TimelineEvent) {
    await this.plugin.app.fileManager.processFrontMatter(event.file, (fm) => {
      const frontmatter: unknown = fm;
      if (!isRecord(frontmatter)) return;
      writeTimelineFrontmatter(frontmatter, { pinned: !event.pinned });
    });
    this.refreshEvents();
  }

  handleTimelineKey(ev: KeyboardEvent) {
    const target = ev.target as HTMLElement;
    if (target.matches('input, textarea, select, [contenteditable="true"]')) return;
    const key = ev.key.toLowerCase();
    if (ev.key === 'ArrowLeft' || key === 'h') { ev.preventDefault(); this.moveSelection(-1); }
    else if (ev.key === 'ArrowRight' || key === 'k') { ev.preventDefault(); this.moveSelection(1); }
    else if (ev.key === 'Enter') { ev.preventDefault(); this.openSelectedEvent(); }
    else if (ev.key === '+' || ev.key === '=') { ev.preventDefault(); this.zoomAtSelection(true); }
    else if (ev.key === '-' || ev.key === '_') { ev.preventDefault(); this.zoomAtSelection(false); }
    else if (ev.key === 'Home') { ev.preventDefault(); this.fitAll(); }
    else if (ev.key === '0') { ev.preventDefault(); this.goPresent(); }
    else if (ev.key === 'Escape') { this.selectedEventPath = null; this.render(); }
  }

  moveSelection(direction: -1 | 1) {
    const events = this.visibleEvents;
    if (!events.length) return;
    const index = events.findIndex((event) => event.file.path === this.selectedEventPath);
    let next: number;
    if (index >= 0) next = (index + direction + events.length) % events.length;
    else {
      const center = (this.start + this.end) / 2;
      let found = -1;
      if (direction > 0) found = events.findIndex((event) => (event.year + event.endYear) / 2 >= center);
      else {
        for (let i = events.length - 1; i >= 0; i--) {
          const event = events[i];
          if ((event.year + event.endYear) / 2 <= center) { found = i; break; }
        }
      }
      next = found >= 0 ? found : direction > 0 ? 0 : events.length - 1;
    }
    const event = events[next]; this.selectedEventPath = event.file.path;
    const year = (event.year + event.endYear) / 2;
    if (year < this.start || year > this.end) {
      const span = this.end - this.start; this.start = year - span / 2; this.end = year + span / 2;
    }
    this.render();
  }

  openSelectedEvent() {
    if (!this.selectedEventPath) this.moveSelection(1);
    const event = this.visibleEvents.find((item) => item.file.path === this.selectedEventPath);
    if (event) void this.plugin.app.workspace.getLeaf('tab').openFile(event.file);
  }

  zoomAtSelection(zoomIn: boolean) {
    const event = this.visibleEvents.find((item) => item.file.path === this.selectedEventPath);
    const x = event ? ((event.year + event.endYear) / 2 - this.start) / (this.end - this.start) * this.canvas.clientWidth : this.canvas.clientWidth / 2;
    this.zoom(zoomIn ? -450 : 450, x);
  }

  beginTouchGesture(ev: PointerEvent) {
    const stage = this.canvas.parentElement!;
    const rect = stage.getBoundingClientRect();
    const point = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    this.touchPointers.set(ev.pointerId, point);
    if (this.touchPointers.size === 1) {
      this.touchStartOnCanvas = ev.target === this.canvas;
      this.touchGestureMoved = false;
      this.touchGesture = { mode: 'pan', start: this.start, end: this.end, anchorX: point.x, distance: 0 };
    } else if (this.touchPointers.size === 2) {
      this.touchGestureMoved = true;
      const [a, b] = [...this.touchPointers.values()];
      this.touchGesture = { mode: 'pinch', start: this.start, end: this.end, anchorX: (a.x + b.x) / 2, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    }
  }

  moveTouchGesture(ev: PointerEvent) {
    const stage = this.canvas.parentElement!;
    const rect = stage.getBoundingClientRect();
    this.touchPointers.set(ev.pointerId, { x: ev.clientX - rect.left, y: ev.clientY - rect.top });
    const gesture = this.touchGesture;
    if (!gesture) return;
    const width = Math.max(1, this.canvas.clientWidth);
    if (gesture.mode === 'pan' && this.touchPointers.size === 1) {
      const point = this.touchPointers.get(ev.pointerId)!;
      const delta = point.x - gesture.anchorX;
      if (Math.abs(delta) > 2) this.touchGestureMoved = true;
      if (!this.touchGestureMoved) return;
      const span = gesture.end - gesture.start;
      const shift = delta / width * span;
      this.start = gesture.start - shift; this.end = gesture.end - shift; this.render();
      return;
    }
    if (this.touchPointers.size >= 2) {
      const [a, b] = [...this.touchPointers.values()];
      const midpoint = (a.x + b.x) / 2;
      const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const baseSpan = gesture.end - gesture.start;
      const span = Math.max(1e-7, Math.min(1e18, baseSpan * gesture.distance / distance));
      const anchorTime = gesture.start + baseSpan * gesture.anchorX / width;
      this.start = anchorTime - span * midpoint / width; this.end = this.start + span;
      this.touchGestureMoved = true; this.render();
    }
  }

  endTouchGesture(ev: PointerEvent, cancelled: boolean) {
    const point = this.touchPointers.get(ev.pointerId);
    const wasSingleTap = !cancelled && this.touchPointers.size === 1 && !this.touchGestureMoved && this.touchStartOnCanvas && point;
    if (wasSingleTap) {
      const stage = this.canvas.parentElement!;
      this.selectAt(ev.clientX - stage.getBoundingClientRect().left);
    }
    this.touchPointers.delete(ev.pointerId);
    if (this.touchPointers.size === 1) {
      const remaining = [...this.touchPointers.values()][0];
      this.touchGesture = { mode: 'pan', start: this.start, end: this.end, anchorX: remaining.x, distance: 0 };
    } else if (this.touchPointers.size === 0) {
      if (this.touchGestureMoved) this.suppressTouchClickUntil = Date.now() + 400;
      this.touchGesture = null; this.touchGestureMoved = false; this.touchStartOnCanvas = false;
    }
  }
}

function formatYear(year: number) {
  const n = Math.round(year); const era = n < 0 ? 'BC' : 'AD';
  const magnitude = Math.abs(n);
  if (magnitude >= 1_000_000) return `${Number(magnitude.toPrecision(3)).toExponential(0)} ${era}`;
  return `${magnitude.toLocaleString()} ${era}`;
}

function parseYear(value: string): number | null {
  const normalized = value.trim().replace(/,/g, '').toUpperCase();
  const match = normalized.match(/^([+-]?\d+(?:\.\d+)?)\s*(BC|BCE|AD|CE)?$/);
  if (!match) return null;
  const magnitude = Number(match[1]); if (!Number.isFinite(magnitude)) return null;
  const era = match[2];
  if ((era === 'BC' || era === 'BCE') && magnitude > 0) return -magnitude;
  if ((era === 'AD' || era === 'CE') && magnitude < 0) return null;
  return magnitude;
}

class SaveViewModal extends Modal {
  onSave: (name: string) => void;
  input!: HTMLInputElement;
  constructor(app: App, onSave: (name: string) => void) { super(app); this.onSave = onSave; }
  onOpen() {
    this.titleEl.setText('Save timeline view');
    this.contentEl.empty();
    this.contentEl.createEl('label', { text: 'Name' });
    this.input = this.contentEl.createEl('input', { attr: { type: 'text', placeholder: 'For example, Early human history' } });
    this.input.addClass('tst-save-view-input');
    this.input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); this.save(); } });
    const buttons = this.contentEl.createDiv({ cls: 'tst-modal-buttons' });
    buttons.createEl('button', { text: 'Cancel' }).onclick = () => this.close();
    buttons.createEl('button', { text: 'Save', cls: 'mod-cta' }).onclick = () => this.save();
    this.input.focus();
  }
  onClose() { this.contentEl.empty(); }
  save() {
    const name = this.input.value.trim();
    if (!name) { this.input.focus(); return; }
    this.onSave(name); this.close();
  }
}

class ConfirmDeleteViewModal extends Modal {
  viewName: string;
  onConfirm: () => Promise<void>;
  constructor(app: App, viewName: string, onConfirm: () => Promise<void>) { super(app); this.viewName = viewName; this.onConfirm = onConfirm; }
  onOpen() {
    this.titleEl.setText('Delete saved view?');
    this.contentEl.empty();
    this.contentEl.createEl('p', { text: `Delete “${this.viewName}”? This cannot be undone.` });
    const buttons = this.contentEl.createDiv({ cls: 'tst-modal-buttons' });
    buttons.createEl('button', { text: 'Cancel' }).onclick = () => this.close();
    const confirm = buttons.createEl('button', { text: 'Delete', cls: 'mod-warning' });
    confirm.onclick = () => { void this.confirmDelete(); };
  }
  onClose() { this.contentEl.empty(); }
  async confirmDelete() { await this.onConfirm(); this.close(); }
}
