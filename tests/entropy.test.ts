import { describe, expect, it } from "vitest";
import {
  classifyCoercion,
  isSequentialKeyboardOrDigit,
  shannonEntropy
} from "../src/analysis/entropy";

describe("shannonEntropy", () => {
  it("returns 0 for empty input", () => {
    expect(shannonEntropy("")).toBe(0);
    expect(shannonEntropy("   ")).toBe(0);
  });

  it("returns 0 for a single repeated character", () => {
    expect(shannonEntropy("0000")).toBe(0);
    expect(shannonEntropy("aaaa")).toBe(0);
  });

  it("is case-insensitive and trims whitespace", () => {
    expect(shannonEntropy(" Ada ")).toBeCloseTo(shannonEntropy("ada"), 10);
  });

  it("returns 2 bits for four distinct equally probable characters", () => {
    expect(shannonEntropy("abcd")).toBeCloseTo(2, 10);
  });
});

describe("isSequentialKeyboardOrDigit", () => {
  it("detects ascending and descending digit walks", () => {
    expect(isSequentialKeyboardOrDigit("1234")).toBe(true);
    expect(isSequentialKeyboardOrDigit("4321")).toBe(true);
    expect(isSequentialKeyboardOrDigit("123456")).toBe(true);
  });

  it("detects QWERTY walks", () => {
    expect(isSequentialKeyboardOrDigit("asdf")).toBe(true);
    expect(isSequentialKeyboardOrDigit("qwer")).toBe(true);
    expect(isSequentialKeyboardOrDigit("zxcv")).toBe(true);
    expect(isSequentialKeyboardOrDigit("ASDF")).toBe(true);
  });

  it("does not flag normal values", () => {
    expect(isSequentialKeyboardOrDigit("5000")).toBe(false);
    expect(isSequentialKeyboardOrDigit("Ada")).toBe(false);
    expect(isSequentialKeyboardOrDigit("08031234567")).toBe(false);
  });
});

describe("classifyCoercion", () => {
  it("flags repeated digit dummy after a validation error", () => {
    const result = classifyCoercion("0000", true);
    expect(result.coerced).toBe(true);
    expect(result.entropy).toBe(0);
  });

  it("flags sequential digit walks", () => {
    expect(classifyCoercion("1234", false).coerced).toBe(true);
  });

  it("flags QWERTY walks", () => {
    expect(classifyCoercion("asdf", false).coerced).toBe(true);
  });

  it("flags repeated letters", () => {
    expect(classifyCoercion("aaaa", false).coerced).toBe(true);
    expect(classifyCoercion("...", false).coerced).toBe(true);
  });

  it("flags low-entropy value after a prior validation error", () => {
    expect(classifyCoercion("55555", true).coerced).toBe(true);
  });

  it("guards real round numbers as false positive", () => {
    expect(classifyCoercion("5000", false).coerced).toBe(false);
    expect(classifyCoercion("10000", false).coerced).toBe(false);
  });

  it("guards real short names as false positive", () => {
    expect(classifyCoercion("Ada", false).coerced).toBe(false);
    expect(classifyCoercion("John", false).coerced).toBe(false);
  });

  it("handles empty input without flagging", () => {
    const result = classifyCoercion("", false);
    expect(result.coerced).toBe(false);
    expect(result.entropy).toBe(0);
  });
});
