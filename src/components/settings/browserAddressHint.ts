import { validateServerBaseUrl } from "../../config/server";

// Presentation only. The scheme pair is a possible explanation for a failed
// request, never a diagnosis or an exception to the connection policy.
export function showBrowserAddressHint(protocol:string, address:string) {
  if (protocol !== "https:") return false;
  const valid=validateServerBaseUrl(address);
  if (!valid.valid) return false;
  const url=new URL(valid.normalizedUrl);
  const host=url.hostname.replace(/\.$/,"");
  return url.protocol==="http:" && !/^(?:127\.\d+\.\d+\.\d+$|\[::1\]$)/.test(host)
    && host!=="localhost" && !host.endsWith(".localhost");
}
