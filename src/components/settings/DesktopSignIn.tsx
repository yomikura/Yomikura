import { unsupportedLogin, useProfileCopy } from "../../locales/profiles/useProfileCopy";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { clearDesktopAuth, hasDesktopAuth, signInToDesktop, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { validateServerBaseUrl } from "../../config/server";
import { hostedLoginAllowed } from "../../api/suwayomi/hostedLogin";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";

export default function DesktopSignIn({ profileId, address, connected }: { profileId: string; address: string; connected?: () => void }) {
  const { copy } = useProfileCopy(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const versionError = useSettingsStore(s => s.connectionStatus === "error" && s.errorMessage === unsupportedLogin);
  const warning = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error && panel.current?.contains(document.activeElement)) {
      warning.current?.scrollIntoView({block:"nearest"});
    }
  }, [error]);
  const signedIn = !working && hasDesktopAuth(address);

  const panel = useRef<HTMLDetailsElement>(null);
  const revision = useDesktopAuthRevision();
  useEffect(() => {
    if (panel.current && (signedIn || connected || location.hash === "#library-login" ||
        /sign in again/i.test(useSettingsStore.getState().errorMessage ?? ""))) panel.current.open = true;
  }, [revision, signedIn, connected]);
  const native = isTauri();
  const validated = validateServerBaseUrl(address);
  const canSignIn = validated.valid && (native ? validated.normalizedUrl.startsWith("https://") : hostedLoginAllowed(validated.normalizedUrl));
  const [uiLogin,setUiLogin] = useState(!native);
  if (!validated.valid || !canSignIn && native) return null;

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setError("");
    setWorking(true);
    form.reset();
    try {
      if (await signInToDesktop(profileId, address, String(fields.get("username") ?? ""), String(fields.get("password") ?? ""), uiLogin)) connected?.();
    } catch (error) {
      setError(error instanceof Error ? error.message : copy.loginFailed);
    } finally {
      setWorking(false);
    }
  }

  return <><details id="library-login" className="yomi-setup-options mt-4" ref={panel}>
    <summary id="library-login-summary">{copy.loginHeading}</summary>
    {!connected && <p className="break-all">{address}</p>}
    {!native && !signedIn && <p>{copy.loginHelp} <a href={address.replace(/\/+$/, "") + "/"} target="_blank" rel="noreferrer" className="underline">{copy.loginOpen}</a> {copy.loginContinue}</p>}
    {!canSignIn ? <p>{copy.loginSame}</p> : signedIn ? <div>
      <p>{copy.loginSigned}</p>
      <button type="button" className="yomi-button yomi-button-secondary" onClick={() => {
        clearDesktopAuth();
        void useSettingsStore.getState().testConnection();
      }}>{copy.loginOut}</button>
    </div> : <form onSubmit={signIn} className="space-y-3">
      {native && <label className="block">{copy.loginMode}
        <select className="yomi-field mt-1 w-full" value={uiLogin ? "ui" : "legacy"} disabled={working} onChange={e => setUiLogin(e.target.value === "ui")}>
          <option value="legacy">Simple Login or Basic Auth</option>
          <option value="ui">UI Login</option>
        </select>
      </label>}
      <p>{uiLogin ? copy.loginGuide : copy.loginLegacy}</p>
      <label className="block">{copy.loginUser}<input dir="auto" className="yomi-field mt-1 w-full" name="username" autoComplete="username" readOnly={working} required maxLength={256} /></label>
      <label className="block">{copy.loginPassword}<input className="yomi-field mt-1 w-full" name="password" type="password" autoComplete="current-password" readOnly={working} required maxLength={1024} /></label>
      <button type="submit" className="yomi-button yomi-button-secondary" aria-disabled={working}>{working ? copy.loginPending : copy.loginSubmit}</button>
      {error && error !== unsupportedLogin && <div>
            <p ref={warning} role="alert">{copy.loginFailed}</p>
            {error !== copy.loginFailed && <details><summary>{copy.loginDetails}</summary><p dir="auto">{error}</p></details>}
          </div>}
    </form>}
  </details>
    {versionError && <p ref={warning} role="alert" className="mt-2 text-sm text-red-300">{copy.loginVersion}</p>}
  </>;
}
