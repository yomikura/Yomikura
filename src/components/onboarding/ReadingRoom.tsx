import { useTranslation } from "../../hooks/useTranslation";
import { storageSize, useStorageLocations, type DiskLocation } from "../../hooks/useStorageLocations";
import { useLayoutEffect, useRef, useState } from "react";
import { LibraryBig, Palette, Bookmark, Check, ChevronDown, CircleCheck, Eclipse, Folder, FolderOpen, HardDrive, Monitor, Moon, Sun } from "lucide-react";
import { paletteFor, PALETTES, type PaletteId } from "../../theme/palettes";
import { PaletteLandscape } from "../PaletteLandscape";

import "./readingRoom.css";
export { detectHostedLibrary } from "./detectHostedLibrary";

const lighting = [
  ["system", "mode_system", Monitor], ["light", "welcome_warm", Sun],
  ["dark", "welcome_ink", Moon], ["black", "welcome_black", Eclipse],
] as const;
type Light = typeof lighting[number][0];

export function PageMark({ page }: { page: 1 | 2 | 3 }) {
  const {t}=useTranslation();
  const Icon = page === 3 ? CircleCheck : Bookmark;
  return <div className="room-mark"><Icon aria-hidden="true" fill={page === 3 ? "none" : "currentColor"} />
    {t("welcome_page",{page:["I","II","III"][page-1]})}
  </div>;
}

export function RoomChoices({ appearance, palette, onLight, onPalette }: {
  appearance: Light; palette: PaletteId; onLight: (mode: Light) => void; onPalette: (id: PaletteId) => void;
}) {
  const {t}=useTranslation();
  return <>
    <fieldset><legend>{t("welcome_light")}</legend>
      <div className="room-lights">
        {lighting.map(([mode, key, Icon]) => (
          <button key={mode} type="button" aria-pressed={appearance === mode} onClick={() => onLight(mode)}>
            <Icon aria-hidden="true" />{t(key)}
          </button>
        ))}
      </div>
    </fieldset>
    <fieldset><legend>{t("appearance_palette")}</legend>
      <div className="room-palettes">
        {PALETTES.map(({ id, name, swatches }) => (
          <button key={id} type="button" aria-pressed={palette === id} aria-description={t(`tone_${id}`) === `tone_${id}` ? undefined : t(`tone_${id}`)} onClick={() => onPalette(id)}>
            <span className="room-thumbnail"><PaletteLandscape id={id} /></span>
            {palette === id && <span className="room-tick"><Check aria-hidden="true" /></span>}
            <span className="room-palette-caption">{name}
              {swatches.map((color) => <i aria-hidden="true" key={color} style={{ backgroundColor: color }} />)}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  </>;
}

export type FolderChoice = { kind: "default" | "portable" } | ({ kind: "custom" } & DiskLocation);

function SetupIllustration({ remote }: { remote: boolean }) {
  return <svg className="room-illustration" aria-hidden="true" viewBox="0 0 64 60" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" strokeLinecap="round">
    {remote ? <>
      <rect x="8" y="7" width="48" height="15" rx="3" fill="currentColor" fillOpacity=".06" />
      <rect x="8" y="26" width="48" height="15" rx="3" fill="currentColor" fillOpacity=".06" />
      <path d="M27 13v3m4-3v3m4-3v3m-8 16v3m4-3v3m4-3v3M32 41v7M13 51h16m6 0h16M42 14.5h6m-6 19h6" />
      <circle cx="16" cy="14.5" r="1.5" fill="currentColor" /><circle cx="16" cy="33.5" r="1.5" fill="currentColor" />
      {[10, 32, 54].map(x => <circle key={x} cx={x} cy="51" r="3" />)}
    </> : <>
      <path d="M26 44l-1 7-7 2v2h28v-2l-7-2-1-7" fill="currentColor" fillOpacity=".12" />
      <rect x="3" y="9" width="58" height="35" rx="4" fill="currentColor" fillOpacity=".07" />
      <path d="M3 38h58M26 51h12" />
      <path d="M32 20q-6-5-14-4v14q8-1 14 4 6-5 14-4V16q-8-1-14 4v14" fill="currentColor" fillOpacity=".16" />
      <path d="M22 21q4 0 6 2m-6 2q4 0 6 2m8-4q3-2 6-2m-6 6q3-2 6-2" strokeWidth="1.1" />
      <path d="M51 1q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9" fill="currentColor" strokeWidth=".7" />
    </>}
  </svg>;
}

export function DesktopChoices({ remote, busy, onRemote, folder, onFolder }: {
  remote: boolean; busy: boolean; onRemote: (remote: boolean) => void;
  folder: FolderChoice; onFolder: (kind: FolderChoice["kind"]) => Promise<boolean>;
}) {
  const {t,language}=useTranslation();
  const { data } = useStorageLocations();
  const selected = folder.kind === "custom" ? folder : folder.kind === "portable" ? data?.portable : data?.defaultLibrary;
  const deviceDrive = data?.profile?.path.match(/^[a-z]:/i)?.[0];
  const label = t(folder.kind === "custom" ? "setup_custom" : folder.kind === "portable" ? "setup_portable" : "welcome_default");
  const toggle = useRef<HTMLButtonElement>(null);
  const pick = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const choose = async (kind: FolderChoice["kind"]) => {
    const accepted = await onFolder(kind);
    restore.current = true;
    if (accepted) setExpanded(false);
  };
  useLayoutEffect(() => {
    if (!restore.current || busy) return;
    restore.current = false;
    if (document.activeElement === document.body) (expanded ? pick : toggle).current?.focus();
  }, [busy,expanded]);
  return <div className="room-options">
    {[false, true].map((server) => (
      <div key={String(server)} className="room-choice" data-selected={server === remote}>
        <button className="room-row" type="button" aria-pressed={server === remote} disabled={busy}
          onClick={() => { if (server !== remote) onRemote(server); }}>
          <SetupIllustration remote={server} />
          <span><strong>{t(server?"welcome_remote":"welcome_here")}</strong>
            <small>{t(server?"welcome_remote_note":"welcome_here_note")}</small>
          </span>
          <i aria-hidden="true" />
        </button>
        {!server && !remote && <div className="room-folder">
          <button type="button" ref={toggle} disabled={busy} aria-label={label + " · "+t("welcome_change")} aria-describedby="library-path device-storage" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <FolderOpen aria-hidden="true" />
            <span className="room-path" id="library-path">{label}{selected && <> · {selected.availableBytes==null ? t("dq_no_free") : t("dq_free",{size:storageSize(selected.availableBytes,language)})}<bdi>{selected.path}</bdi></>}</span>
            <strong>{t("welcome_change")} <ChevronDown aria-hidden="true" /></strong>
          </button>
          <p className="room-storage-note" id="device-storage">{t("welcome_local_note")}{deviceDrive && <bdi> {deviceDrive}</bdi>}</p>
          {expanded && <div className="room-folder-options">
            <p>{t("setup_hint")}</p>
            <button type="button" disabled={busy} onClick={() => void choose("default")}><Folder aria-hidden="true" />{t("welcome_default")}</button>
            <button type="button" ref={pick} disabled={busy} onClick={() => void choose("custom")}><FolderOpen aria-hidden="true" />{t("setup_choose")}</button>
            <button type="button" disabled={busy} onClick={() => void choose("portable")}><HardDrive aria-hidden="true" />{t("setup_portable")}</button>
          </div>}
        </div>}
      </div>
    ))}
  </div>;
}

export function SetupSteps({ java, server }: {
  java: "checking" | "downloading" | "installed";
  server: "idle" | "preparing" | "starting" | "confirming" | "running";
}) {
  const {t}=useTranslation();
  const index = java === "checking" ? 0 : java === "downloading" ? 1
    : server === "running" ? 4 : server === "starting" || server === "confirming" ? 3 : 2;
  const labels = [t("welcome_check"),t("welcome_prepare"),t("welcome_files"),
    t(server==="confirming"?"welcome_verify":"welcome_opening")];
  return <ol className="room-steps" aria-label={t("welcome_setup")}>
    {labels.map((label, i) => <li key={i} aria-current={index === i ? "step" : undefined} data-done={i < index}>
      <span>{i < index && <Check aria-hidden="true" />}</span>
      {i < index && <span className="sr-only">{t("setup_complete")} · </span>}{label}
    </li>)}
  </ol>;
}

export function RoomSummary({ palette, appearance, remote, portable }: {
  palette: PaletteId; appearance: Light; remote: boolean; portable: boolean;
}) {
  const {t}=useTranslation();
  const light = t(lighting.find(([mode]) => mode === appearance)![1]);
  return <dl className="room-summary">
    <div><dt><Palette aria-hidden="true" />{t("appearance")}</dt><dd>{paletteFor(palette).name} · {light}</dd></div>
    <div><dt><LibraryBig aria-hidden="true" />{t("library")}</dt><dd>{t(remote ? "setup_remote" : portable ? "setup_carry" : "setup_here")}</dd></div>
  </dl>;
}
