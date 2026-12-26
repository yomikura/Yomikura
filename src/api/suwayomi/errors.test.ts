import { GraphqlError } from "../graphql/transport";
import { describe, expect, it } from "vitest";
import { classifySourceProblem, getErrorMessage } from "./errors";

describe("classifySourceProblem", () => {
  it.each([
    ["HTTP 429 too many requests", "rate-limit"],
    ["HTTP 404 not found", "not-found"],
    ["PKIX path building failed: certificate_unknown", "certificate"],
    ["request timed out after 30 seconds", "timeout"],
    ["HTTP 403 forbidden", "access-denied"],
    ["HTTP 500 internal server error", "source-down"],
    ["HTTP 503 service unavailable", "source-down"],
    ["Exception while fetching data (/fetchChapterPages): Source not installed: 4176279093936321841", "source-missing"],
  ])("maps %s to %s", (message, kind) => {
    expect(classifySourceProblem(new Error(message)).kind).toBe(kind);
  });

  it("gives a recovery plan even for an unknown source error", () => {
    const problem = classifySourceProblem(new Error("extension returned malformed data"));
    expect(problem.title).toBe("Source request failed");
    expect(problem.detail).toContain("Try again");
  });

  it("hides GraphQL chapter internals behind a useful recovery message", () => {
    const problem = classifySourceProblem(new Error("The field at path '/chapter' was declared as a non null type"));
    expect(problem.title).toBe("The chapter couldn’t be loaded");
    expect(problem.detail).not.toContain("non null type");
  });

  it("does not render certificate stack traces to readers", () => {
    const problem = classifySourceProblem(new Error("PKIX path building failed: javax.net.ssl.SSLHandshakeException"));
    expect(problem.detail).not.toContain("PKIX");
    expect(problem.detail).not.toContain("SSLHandshakeException");
  });

  it("never returns raw upstream diagnostics from the UI error helper", () => {
    const detail = getErrorMessage(new Error("java.lang.IllegalStateException: private backend path"));
    expect(detail).not.toContain("IllegalStateException");
    expect(detail).not.toContain("private backend path");
  });
  it("explains unavailable libraries without a hard-coded development address", () => {
    const problem = classifySourceProblem(new TypeError("Failed to fetch"));
    expect(problem.title).toBe("Your library couldn’t be reached");
    expect(problem.detail).toContain("saved chapters");
    expect(problem.detail).not.toMatch(/127\.0\.0\.1|CORS|localhost/);
  });
});

it.each(["Chapter 4291","edition 150042", "source ID 403091", "book /chapter/404", "chapter 451", "lookup 503 failed"])("does not turn identifiers into a diagnosis · %s",message=>{
  expect(classifySourceProblem(message).kind).toBe("unknown");
});

it.each([401,403])("separates a library HTTP %i from a source denying access",status=>{
  const fromLibrary=new GraphqlError({status,errors:[{message:"Forbidden"}]});
  expect(classifySourceProblem(fromLibrary).kind).toBe("library-access");
  expect(classifySourceProblem(new GraphqlError({status:200,errors:[{message:"HTTP "+status}]})).kind).toBe("access-denied");
});
it("does not blame a website for an HTTP transport error",()=>{
  const problem=classifySourceProblem(new GraphqlError({status:503}));
  expect(problem.owner).toBe("server");
  expect(problem.detail).not.toMatch(/source|website/i);
});
it.each(["UnknownHostException","PKIX error","KCEF","Cloudflare","Failed to fetch","HTTP 500"])("keeps generic operations independent of source and system assumptions · %s",message=>{
  expect(getErrorMessage(message)).not.toMatch(/source|extension|chapter|saved|website/i);
  expect(classifySourceProblem(message).detail).not.toMatch(/your machine|still on|sandbox|Windows|DNS to|certificate settings/i);
});

it.each([
  [new GraphqlError({status:403}),"recovery_library_access"],
  [new Error("Failed to fetch"),"request_connection"],
  [new Error("HTTP 429"),"request_limit"],
  [new Error("timed out"),"request_timeout"],
  [new Error("internal path and private details"),"request_unknown"],
] as const)("selects safe localized recovery without exposing diagnostic data · %s",(error,expected)=>{
  expect(getErrorMessage(error, key => "Translated " + key)).toBe("Translated " + expected);
  const fallback = getErrorMessage(error);
  expect(fallback).not.toContain("internal path");
  expect(fallback).not.toBe(expected);
  expect(getErrorMessage(error, key => key)).toBe(fallback);
  expect(getErrorMessage(error, () => "")).toBe(fallback);
});
