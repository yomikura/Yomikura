import { useLocation } from "react-router-dom";
import { RememberShelf } from "./RememberShelf";
import { InvertSelection } from "../../components/ui/InvertSelection";
import { groupLabels, type Grouping } from "./libraryFacets";
import { CollectionBar, CollectionPicker, type Shelf } from "./CollectionBar";
import { LibraryRefresh, PullPreference } from "../../components/library/RefreshActions";
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Tag, ArrowUp, FolderEdit, Grid2X2, List, ListChecks, MoreHorizontal, Shuffle, SlidersHorizontal, X } from "lucide-react";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { LibraryUpdateButton } from "../../components/library/LibraryUpdateButton";
import { useSettingsStore, type LibrarySortMode, type LibraryViewMode } from "../../stores/useSettingsStore";
import { useTranslation } from "../../hooks/useTranslation";
import type { LibraryFilterSet } from "../../stores/experiencePreferences";
import { activeLibraryFilterCount } from "./libraryPreferences";
import { LibraryFilterChoices } from "./LibraryFilterChoices";
import { LibraryToolbarPanel } from "./LibraryToolbarPanel";

export interface Category { id: string | number; name: string }
interface LibraryFiltersProps {
  filterTrigger: React.RefObject<HTMLButtonElement>;
  rules: Shelf[];
  labels?:()=>void;
  editRules?: () => void;
  groupViews: Shelf[];
  grouping: Grouping;
  onGroupChange: (value: Grouping) => void;
  canScope: boolean;
  shuffle: () => void;
  search: ReactNode;
  count: number;
  bookDetails: ReactNode;
  detailFilters: number;
  onClearDetails: () => void;
  filterChoices: LibraryFilterSet;
  onFilterChoicesChange: (value: LibraryFilterSet) => void;
  perCategorySort: boolean;
  onPerCategorySortChange: (enabled: boolean) => void;
  downloadCounts?: Partial<Record<string, number>>;
  serverAvailable?: boolean;
  filtered: boolean;
  categories: Category[];
  activeCategoryId: string | number | null;
  onCategorySelect: (id: string | number | null) => void;
  onManageCategories: () => void;
  onPickBook: () => void;
  isSelectMode?: boolean;
  selectedCount?: number;
  hiddenSelectionCount?: number;
  allVisibleSelected?: boolean;
  hasVisibleBooks?: boolean;
  onSelectAll?: () => void;
  onInvert?: () => void;
  onCancelSelect?: () => void;
  onStartSelect?: () => void;
  viewMode: LibraryViewMode;
  sortMode: LibrarySortMode;
  sortDescending: boolean;
  onViewModeChange: (mode: LibraryViewMode) => void;
  onSortModeChange: (mode: LibrarySortMode) => void;
  onSortDirectionChange: (descending: boolean) => void;
}

type Panel = "filters" | "display" | "actions";

export function LibraryFilters(props: LibraryFiltersProps) {
  const { t,language } = useTranslation();
  const location=useLocation();
  const [panel, setPanel] = useState<Panel | null>(props.detailFilters && !location.state?.resumeEntry ? "filters" : null);
  const actions=useRef<HTMLButtonElement>(null);
  const cancel=useRef<HTMLButtonElement>(null);
  const switching=useRef(false);
  useLayoutEffect(()=>{
    if(!switching.current)return;
    switching.current=false;
    (props.isSelectMode?cancel:actions).current?.focus({preventScroll:true});
  },[props.isSelectMode]);
  const leaveSelection=()=>{switching.current=true;props.onCancelSelect?.()};
  const toolbarRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const updateScrollState = () => {
      toolbar.toggleAttribute("data-scrolled", window.scrollY > 0);
      toolbar.toggleAttribute("data-deep", window.scrollY > 190);
    };
    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    return () => window.removeEventListener("scroll", updateScrollState);
  }, [props.isSelectMode]);
  const setOpen = (name: Panel) => (open: boolean) => setPanel(current => open ? name : current === name ? null : current);
  const runAction = (action?: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.closest(".yomi-toolbar-anchor")?.querySelector("button")?.focus({ preventScroll: true });
    setPanel(null);
    action?.();
  };
  const coverDensity = useSettingsStore(state => state.coverDensity);
  const setCoverDensity = useSettingsStore(state => state.setCoverDensity);
  const { experience, updateExperience } = useSettingsStore();
  const filterCount = activeLibraryFilterCount(props.filterChoices) + props.detailFilters;

  if (props.isSelectMode) return <div className="yomi-selection-bar flex-wrap">
    <button ref={cancel} className="yomi-icon-button" onClick={leaveSelection} aria-label={t("lib_cancel")}><X /></button>
    <div><strong role="status">{t(props.hiddenSelectionCount?"chapter_selected_hidden":"chapter_selected",{count:props.selectedCount??0,hidden:props.hiddenSelectionCount??0})}</strong><p className="mt-1 text-xs text-slate-400">{t("chapter_range_hint")}</p></div>
    {props.search}
    <div className="ms-auto flex flex-wrap gap-2"><button className="yomi-button yomi-button-secondary" onClick={props.onSelectAll} disabled={!props.hasVisibleBooks}>{props.allVisibleSelected ? t("chapter_deselect_visible") : t("chapter_select_visible")}</button>
      {props.onInvert && <InvertSelection disabled={!props.hasVisibleBooks} invert={props.onInvert}/>}
      <button className="yomi-button yomi-button-primary" onClick={leaveSelection}>{t("chapter_selection_done")}</button>
    </div>
  </div>;

  const groupName=(id:Grouping)=>t(id==="collections"?"restore_categories":`lib_${id}`);
  const groupViews=props.groupViews.map(v=>({...v,group:groupName(props.grouping)}));
  const reading = t("reading_status");
  const smart = [
    {id:"smart:reading",name:t("reading"),group:reading},
    {id:"smart:plan_to_read",name:t("plan_to_read"),group:reading},
    {id:"smart:completed",name:t("completed"),group:reading},
  ];
  const saved = [
    {id:"smart:downloaded",name:t("downloaded"),group:t("lib_copies")},
    {id:"smart:on_device",name:t("on_device"),group:t("lib_copies")},
    {id:"smart:on_server",name:t("on_server"),group:t("lib_copies"),disabled:!props.serverAvailable},
  ];
  const custom = props.categories.map(c => ({id:String(c.id),name:c.name,group:t("restore_categories")}));
  const all = {id:"",name:t("lib_all")};
  const views: Shelf[] = [{id:"",name:t("history_all")},...custom.map(c => smart.some(v => v.name===c.name) || c.name===t("history_all") ? {...c,name:c.name+" · "+t("lib_collection")} : c),
    ...props.rules,...smart,...saved.filter(v=>!v.disabled)];
  const shared = {active:String(props.activeCategoryId ?? ""),select:props.onCategorySelect,counts:props.downloadCounts ?? {}};
  return <div ref={toolbarRef} className="yomi-library-tools">
    <CollectionBar {...shared} views={props.grouping === "collections" ? views : [views[0], ...groupViews]} />
    <div className="yomi-shelf-controls">
      <CollectionPicker {...shared} views={[all,...props.rules,...groupViews,...smart,...saved,...custom]} manage={props.serverAvailable ? props.onManageCategories : undefined} />
      <small className="shelf-total">{t(props.count===1?"lib_count_one":"lib_count",{count:props.count})}</small>
      <div className="shelf-find">{props.search}</div>
      <LibraryRefresh active={props.activeCategoryId} categories={props.categories} filtered={props.filtered} button />
      <div className="yomi-shelf-sort">
        <ThemedSelect className="yomi-shelf-sort-select" aria-label={t("lib_sort")} value={props.sortMode}
          onValueChange={(value) => props.onSortModeChange(value as LibrarySortMode)}>
          <option value="title">{t("lib_title")}</option><option value="unread">{t("unread")}</option><option value="status">{t("reading_status")}</option>
          <option value="last_read">{t("sample_last")}</option><option value="latest_update">{t("lib_latest")}</option>
          <option value="last_fetched">{t("lib_fetched")}</option><option value="shuffle">{t("lib_shuffle")}</option>
          <option value="date_added">{t("lib_added")}</option><option value="total_chapters">{t("lib_total")}</option>
        </ThemedSelect>
        <button type="button" className="yomi-toolbar-button yomi-sort-direction" aria-label={props.sortDescending ? t("lib_asc") : t("lib_desc")}
          data-tooltip="" onClick={() => props.onSortDirectionChange(!props.sortDescending)}>
          <ArrowUp data-descending={props.sortDescending || undefined} aria-hidden="true" />
        </button>
      </div>

      <LibraryToolbarPanel buttonRef={props.filterTrigger} label={t("filters")} open={panel === "filters"} onOpenChange={setOpen("filters")} panelClass="yomi-toolbar-filter-panel"
        tooltip={filterCount ? t("filters")+" · "+filterCount : t("filters")}
        trigger={<><SlidersHorizontal aria-hidden="true" /><span className="yomi-toolbar-label">{t("filters")}</span>{filterCount > 0 && <span className="yomi-toolbar-filter-count" aria-hidden="true">{filterCount}</span>}</>}>
        <LibraryFilterChoices canScope={props.canScope} value={props.filterChoices} onChange={props.onFilterChoicesChange}
          perCategorySort={props.perCategorySort} onPerCategorySortChange={props.onPerCategorySortChange}
          detailFilters={props.detailFilters} onClearDetails={props.onClearDetails}>{props.bookDetails}</LibraryFilterChoices>
      </LibraryToolbarPanel>

      <LibraryToolbarPanel label={t("lib_display")} open={panel === "display"} onOpenChange={setOpen("display")}
        trigger={<>{props.viewMode === "grid" ? <Grid2X2 aria-hidden="true" /> : <List aria-hidden="true" />}</>}>
        <header className="yomi-toolbar-panel-heading"><strong>{t("lib_display")}</strong></header>
        <div className="yomi-display-choices">
          <label className="text-xs text-slate-300">{t("lib_group")}
            <ThemedSelect className="yomi-field mt-1 w-full" aria-label={t("lib_group")} value={props.grouping}
              onValueChange={value => props.onGroupChange(value as Grouping)}>
              {(Object.keys(groupLabels) as Grouping[]).map(id => <option value={id} key={id}>{groupName(id)}</option>)}
            </ThemedSelect>
          </label>
          <fieldset><legend>{t("layout")}</legend><div className="yomi-toolbar-segment">
            <button type="button" aria-label={t("lib_grid")} aria-pressed={props.viewMode === "grid"} onClick={() => props.onViewModeChange("grid")}>{language==="en"?"Grid":t("lib_grid")}</button>
            <button type="button" aria-label={t("lib_list")} aria-pressed={props.viewMode === "list"} onClick={() => props.onViewModeChange("list")}>{language==="en"?"List":t("lib_list")}</button>
          </div></fieldset>
          {props.viewMode === "grid" && <fieldset><legend>{t("lib_size")}</legend><div className="yomi-toolbar-segment">
            {(["compact", "normal", "spacious"] as const).map(density => <button type="button" key={density}
              aria-pressed={coverDensity === density} onClick={() => setCoverDensity(density)}>{t(`lib_${density}`)}</button>)}
          </div></fieldset>}
          {props.viewMode === "grid" && <label className="yomi-filter-sort-setting"><input type="checkbox" checked={!experience.hideUnreadBadge}
            onChange={e => updateExperience({ hideUnreadBadge: !e.target.checked })} />{t("lib_badge")}</label>}
        </div>
        <RememberShelf selected={props.activeCategoryId??null}/>
      </LibraryToolbarPanel>

      <LibraryToolbarPanel buttonRef={actions} label={t("lib_actions")} open={panel === "actions"} onOpenChange={setOpen("actions")}
        trigger={<MoreHorizontal aria-hidden="true" />}>
        <header className="yomi-toolbar-panel-heading"><strong>{t("lib_actions")}</strong></header>
        <div className="yomi-toolbar-actions">
          <button type="button" onClick={runAction(props.onManageCategories)}><FolderEdit aria-hidden="true" />{t("lib_manage")}</button>
          {props.labels && <button type="button" onClick={runAction(props.labels)}><Tag aria-hidden="true"/>{t("labels_title")}</button>}
          {props.editRules && <button type="button" onClick={runAction(props.editRules)}><SlidersHorizontal aria-hidden="true"/>{t("smart_title")}</button>}
          <button type="button" onClick={runAction(()=>{switching.current=true;props.onStartSelect?.()})} disabled={!props.hasVisibleBooks}><ListChecks aria-hidden="true" />{t("lib_select")}</button>
          <button type="button" onClick={runAction(props.onPickBook)} disabled={!props.hasVisibleBooks}><Shuffle aria-hidden="true" />{t("lib_surprise")}</button>
          {props.sortMode === "shuffle" && <button type="button" onClick={runAction(props.shuffle)}><Shuffle />{t("lib_again")}</button>}
          <LibraryUpdateButton global />
          <PullPreference />
        </div>
      </LibraryToolbarPanel>
    </div>
  </div>;
}
