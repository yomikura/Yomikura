import { DiscoverCopy, useDiscoverCopy } from "../../locales/discover/DiscoverCopy";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { currentAuthRevision, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { Waiting } from "../../components/ui/Waiting";
import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createGraphqlClient } from "../../api/graphql/client";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
type Field = { __typename: string; key?: string | null; title?: string | null; summary?: string | null; enabled?: boolean; visible?: boolean; valueBool?: boolean | null; defaultBool?: boolean | null; valueString?: string | null; defaultString?: string | null; valueStrings?: string[] | null; defaultStrings?: string[] | null; entries?: string[]; entryValues?: string[] };
type Value = boolean | string | string[];
const valueOf = (field: Field): Value => field.__typename === "MultiSelectListPreference" ? field.valueStrings ?? field.defaultStrings ?? [] : ["SwitchPreference", "CheckBoxPreference"].includes(field.__typename) ? field.valueBool ?? field.defaultBool ?? false : field.valueString ?? field.defaultString ?? "";
const equal = (a: Value, b: Value) => Array.isArray(a) && Array.isArray(b) ? JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort()) : a === b;
// The API takes a position, but the source can replace a field at that
// position. Never move text or password visibility to a different field.
const fieldId = (index: number, field: Field) => JSON.stringify([
  index, field.__typename, field.key, field.title, field.entries, field.entryValues,
]);

export default function SourcePrefsPage() {
  return <DiscoverCopy><SourceSettings /></DiscoverCopy>;
}

function SourceSettings() {
  const { sourceId } = useParams<{ sourceId: string }>(), backend = useProgressBackend();
  const profile = useSettingsStore(state => state.activeProfileId);
  const auth = useDesktopAuthRevision();
  const copy = useDiscoverCopy();
  if (!backend || !sourceId) return <p>{copy.reconnect}</p>;
  const owner = JSON.stringify([backend.key, backend.libraryId, profile, auth]);
  return <SourcePreferences key={JSON.stringify([owner, sourceId])} backend={backend} sourceId={sourceId} owner={owner} />;
}

function SourcePreferences({ backend, sourceId, owner }: { backend: ProgressBackend; sourceId: string; owner: string }) {
  const copy = useDiscoverCopy();
  const checkOwner = () => {
    if (!isSelectedLibrary(backend) ||
        JSON.stringify([backend.key, backend.libraryId, useSettingsStore.getState().activeProfileId, currentAuthRevision()]) !== owner)
      throw new Error("Library changed");
  };
  const heading = useRef<HTMLHeadingElement>(null);
  const fromResults = useLocation().state?.fromSourceResults === true;
  const navigate = useNavigate();
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const client = useQueryClient(), key = ["source-preferences", sourceId, owner];
  const [drafts, setDrafts] = useState<Record<string, string>>({}), [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const query = useQuery({ queryKey: key, gcTime: 0, retry: false, refetchOnWindowFocus: false, queryFn: async ({ signal }) => {
    checkOwner();
    const data = await sdk.GetSourcePreferences({ sourceId }, undefined, AbortSignal.any([signal, AbortSignal.timeout(15000)]));
    checkOwner();
    if (String(data.source.id) !== sourceId) throw new Error("Source changed");
    return data;
  } });
  const update = useMutation({ mutationFn: async ({ index, field, value }: { index: number; field: Field; value: Value }) => {
    checkOwner();
    const fresh = await sdk.GetSourcePreferences({ sourceId }, undefined, AbortSignal.timeout(15000));
    checkOwner();
    const current = fresh.source.preferences[index] as Field;
    if (String(fresh.source.id) !== sourceId || !current?.enabled || !current.visible ||
        fieldId(index, current) !== fieldId(index, field) || !equal(valueOf(current), valueOf(field)))
      throw new Error("Source settings changed");
    const fieldName = ({ CheckBoxPreference: "checkBoxState", SwitchPreference: "switchState", EditTextPreference: "editTextState", ListPreference: "listState", MultiSelectListPreference: "multiSelectState" } as Record<string, string>)[field.__typename];
    if (!fieldName) throw new Error("Unsupported preference");
    const saved = (await sdk.UpdateSourcePreference({ input: { source: sourceId, change: { position: index, [fieldName]: value } } }, undefined, AbortSignal.timeout(15000))).updateSourcePreference;
    checkOwner();
    if (!saved) throw new Error("Unconfirmed source preference");
    const confirmed = saved.preferences[index] as Field;
    if (String(saved.source.id) !== sourceId || confirmed?.__typename !== field.__typename || confirmed.key !== field.key || !equal(valueOf(confirmed), value)) throw new Error("Unconfirmed source preference");
    return fieldId(index, field);
  }, onSuccess: (identity) => {
    setDrafts((previous) => { const next = { ...previous }; delete next[identity]; return next; });
    setRevealed({});
    void client.invalidateQueries({ queryKey: key });
    void client.invalidateQueries({ queryKey: ["global-search-batch"] });
    void client.invalidateQueries({ queryKey: ["source-browse"] });
  } });
  const reload = async (button: HTMLButtonElement) => {
    if (query.isFetching) return;
    setRevealed({});
    const result = await query.refetch();
    if (!result.isSuccess) return;
    const original = update.variables;
    const target = original && result.data.source.preferences[original.index] as Field | undefined;
    if (document.activeElement === button) {
      const same = target && original && fieldId(original.index, target) === fieldId(original.index, original.field);
      const input = same ? button.closest(".yomi-workspace")?.querySelector<HTMLElement>(
        `[data-pref-index="${original.index}"] input:enabled`) : null;
      (input ?? heading.current)?.focus();
      if (document.activeElement === button) heading.current?.focus();
    }
    update.reset();
  };
  const fields = query.data?.source.preferences as Field[] | undefined;
  return <div className="yomi-workspace max-w-4xl"><div className="yomi-workspace-head"><div>{fromResults
    ? <button type="button" className="yomi-text-link text-xs" onClick={() => navigate(-1)}>{copy.prefResults}</button>
    : <Link className="yomi-text-link text-xs" to="/browse/sources">{copy.back}</Link>}
    <h1 ref={heading} tabIndex={-1}>{query.data?.source.name ?? copy.prefTitle}</h1><p>{copy.prefInfo}</p></div></div>
    {query.isPending ? <Waiting message="wait_settings" shape="chapters"/> : query.isError ? <p role="alert">{copy.prefLoad} <button className="yomi-text-link" aria-disabled={query.isFetching} onClick={event => void reload(event.currentTarget)}>{copy.prefReload}</button></p> : <section className="yomi-surface p-5 sm:p-6" aria-label={copy.prefGroup}>
      {fields?.map((field, index) => {
        if (!field.visible) return null;
        const identity = fieldId(index, field);
        const title = field.title || field.key || `${copy.prefSetting} ${index + 1}`;
        const value = valueOf(field), disabled = !field.enabled || update.isPending;
        const save = (value: Value) => { if (!disabled) update.mutate({ index, field, value }); };
        const sensitive = /password|token|secret|key|auth/i.test(`${field.key ?? ""} ${title}`);
        return <div key={identity} data-pref-index={index} className="border-b border-white/10 py-5 first:pt-0 last:border-0 last:pb-0"><h2 className="text-sm font-semibold text-slate-200">{title}</h2>{field.summary && <p className="mt-2 text-xs leading-6 text-slate-400">{field.summary}</p>}
          {typeof value === "boolean" ? <label className="mt-3 flex items-center gap-3 text-sm text-slate-300"><input type="checkbox" aria-label={title} checked={value} disabled={disabled} onChange={(event) => save(event.target.checked)} />{value ? copy.prefOn : copy.prefOff}</label>
          : Array.isArray(value) ? <fieldset className="mt-3 flex flex-wrap gap-4" disabled={disabled} aria-label={title}>{field.entries?.map((entry, option) => { const id = field.entryValues?.[option] ?? entry; return <label key={id} className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={value.includes(id)} onChange={(event) => save(event.target.checked ? [...value, id] : value.filter((item) => item !== id))} />{entry}</label>; })}</fieldset>
          : field.__typename === "ListPreference" ? <ThemedSelect className="yomi-field mt-3 max-w-sm" aria-label={title} value={value} disabled={disabled} onValueChange={save}>{field.entries?.map((entry, option) => <option key={option} value={field.entryValues?.[option] ?? entry}>{entry}</option>)}</ThemedSelect>
          : <div className="mt-3 flex flex-wrap gap-2"><input className="yomi-field min-w-0 flex-1" aria-label={title} type={sensitive && !revealed[identity] ? "password" : "text"} value={drafts[identity] ?? value} disabled={disabled} onChange={(event) => setDrafts({ ...drafts, [identity]: event.target.value })} />{sensitive && <button className="yomi-button yomi-button-secondary" onClick={() => setRevealed({ ...revealed, [identity]: !revealed[identity] })}>{revealed[identity] ? copy.prefMask : copy.prefReveal} {title}</button>}<button className="yomi-button yomi-button-secondary" aria-disabled={disabled || drafts[identity] === undefined} onClick={() => { if (drafts[identity] !== undefined) save(drafts[identity]); }}>{copy.prefSave} {title}</button></div>}
          {update.isPending && update.variables.index === index && <Waiting message="wait_saving"/>}
        </div>;
      })}{!fields?.some((field) => field.visible) && <p className="text-sm text-slate-400">{copy.prefEmpty}</p>}
    </section>}
    {update.isError && !query.isError && <p role="alert" className="mt-4 text-sm text-red-300">{copy.prefError} <button type="button" className="yomi-text-link" aria-disabled={query.isFetching} onClick={event => void reload(event.currentTarget)}>{copy.prefReload}</button></p>}{update.isSuccess && !query.isError && <p role="status" className="mt-4 text-sm text-slate-400">{copy.prefSaved}</p>}
  </div>;
}
