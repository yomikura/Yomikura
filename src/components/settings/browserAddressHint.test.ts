import { expect, it } from "vitest";
import { showBrowserAddressHint } from "./browserAddressHint";

it.each([
  "https://reader.example/library", "http://localhost:4567", "HTTP://LOCALHOST./",
  "http://local.localhost/", "http://[::1]:4567", "http://127.0.0.2", "http://127.1",
  "invalid", "http://user:pass@host.example", "file:///server",
])("avoids scheme advice for a compatible or invalid library %s",address=>{
  expect(showBrowserAddressHint("https:",address)).toBe(false);
});

it.each(["http://192.168.1.5:4567", "HTTP://library.example/books", "http://127.example", "http://localhost.example"])("recognizes a possible mixed connection for %s",address=>{
  expect(showBrowserAddressHint("https:",address)).toBe(true);
  expect(showBrowserAddressHint("http:",address)).toBe(false);
});
