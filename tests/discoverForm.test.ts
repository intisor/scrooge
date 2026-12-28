import { describe, expect, it } from "vitest";
import { classifyFormFields, type RawFieldDescriptor } from "../src/personas/discoverForm";

function field(overrides: Partial<RawFieldDescriptor>): RawFieldDescriptor {
  return {
    tag: "INPUT",
    type: "text",
    id: "",
    name: "",
    placeholder: "",
    autocomplete: "",
    ariaLabel: "",
    labelText: "",
    selector: "#x",
    text: "",
    ...overrides
  };
}

describe("classifyFormFields", () => {
  it("maps standard SaaS checkout/contact forms without hardcoded IDs", () => {
    const discovered = classifyFormFields([
      field({ id: "full_name", labelText: "Full name", selector: "#full_name" }),
      field({ type: "email", name: "work_email", selector: 'input[name="work_email"]' }),
      field({ type: "tel", placeholder: "WhatsApp number", selector: 'input[type="tel"]' }),
      field({ id: "total_budget", labelText: "Budget (NGN)", selector: "#total_budget" }),
      field({ tag: "BUTTON", type: "submit", text: "Complete Order", selector: "button[type=submit]" })
    ]);

    expect(discovered.customerName).toBe("#full_name");
    expect(discovered.email).toBe('input[name="work_email"]');
    expect(discovered.phone).toBe('input[type="tel"]');
    expect(discovered.amount).toBe("#total_budget");
    expect(discovered.submit).toBe("button[type=submit]");
    expect(discovered.source).toBe("semantic-heuristic");
  });

  it("handles incomplete forms gracefully without throwing", () => {
    const discovered = classifyFormFields([
      field({ type: "email", id: "newsletter", selector: "#newsletter" }),
      field({ tag: "BUTTON", type: "submit", text: "Subscribe", selector: "#sub" })
    ]);

    expect(discovered.email).toBe("#newsletter");
    expect(discovered.submit).toBe("#sub");
    expect(discovered.phone).toBeUndefined();
    expect(discovered.amount).toBeUndefined();
  });
});
