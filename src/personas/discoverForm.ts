import type { Page } from "playwright";

export interface DiscoveredForm {
  customerName?: string;
  email?: string;
  phone?: string;
  amount?: string;
  submit?: string;
  source: "demo-exact" | "semantic-heuristic";
}

export interface RawFieldDescriptor {
  tag: string;
  type: string;
  id: string;
  name: string;
  placeholder: string;
  autocomplete: string;
  ariaLabel: string;
  labelText: string;
  selector: string;
  text: string;
}

/**
 * Pure heuristic classifier so it can be unit-tested without a browser.
 */
export function classifyFormFields(fields: RawFieldDescriptor[]): DiscoveredForm {
  const result: DiscoveredForm = { source: "semantic-heuristic" };

  const matchField = (haystack: string, patterns: RegExp[]): boolean =>
    patterns.some((re) => re.test(haystack));

  for (const field of fields) {
    const tag = field.tag.toLowerCase();
    const type = field.type.toLowerCase();
    const combined = `${field.id} ${field.name} ${field.placeholder} ${field.autocomplete} ${field.ariaLabel} ${field.labelText}`.toLowerCase();

    if (tag === "button" || type === "submit") {
      if (!result.submit && (type === "submit" || /submit|place|order|save|send|continue|book|buy/i.test(field.text + " " + combined))) {
        result.submit = field.selector;
      }
      continue;
    }

    if (!result.email && (type === "email" || matchField(combined, [/\bemail\b/, /\be-mail\b/]))) {
      result.email = field.selector;
      continue;
    }
    if (!result.phone && (type === "tel" || matchField(combined, [/\bphone\b/, /\bmobile\b/, /\bwhatsapp\b/, /\btel\b/]))) {
      result.phone = field.selector;
      continue;
    }
    if (!result.amount && matchField(combined, [/\bamount\b/, /\bbudget\b/, /\bprice\b/, /\btotal\b/, /\bcost\b/, /\bdeposit\b/])) {
      result.amount = field.selector;
      continue;
    }
    if (!result.customerName && matchField(combined, [/\bcustomer\b/, /\bfull.?name\b/, /\bname\b/, /\byour name\b/])) {
      result.customerName = field.selector;
      continue;
    }
  }

  return result;
}

/**
 * Inspects a live Playwright page and maps real-world forms onto Scrooge's
 * semantic fields (falling back cleanly to demo-shop's exact IDs).
 */
export async function discoverFormSelectors(page: Page): Promise<DiscoveredForm> {
  const hasExact = await page.evaluate(() => {
    return !!(
      document.querySelector("#customerName") &&
      document.querySelector("#email") &&
      document.querySelector("#phone") &&
      document.querySelector("#submitBtn")
    );
  });

  if (hasExact) {
    return {
      customerName: "#customerName",
      email: "#email",
      phone: "#phone",
      amount: "#amount",
      submit: "#submitBtn",
      source: "demo-exact"
    };
  }

  const descriptors = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll("input, textarea, button"));
    return els.map((el, idx) => {
      const htmlEl = el as HTMLElement & { type?: string; name?: string; placeholder?: string; autocomplete?: string };
      const id = el.id || "";
      const name = htmlEl.name || "";
      let labelText = "";
      if (id) {
        const lbl = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        labelText = lbl?.textContent?.trim() ?? "";
      }
      if (!labelText) {
        const parentLbl = el.closest("label");
        labelText = parentLbl?.textContent?.trim() ?? "";
      }
      const selector = id
        ? `#${CSS.escape(id)}`
        : name
          ? `${el.tagName.toLowerCase()}[name="${CSS.escape(name)}"]`
          : `${el.tagName.toLowerCase()}:nth-of-type(${idx + 1})`;
      return {
        tag: el.tagName,
        type: htmlEl.type || "",
        id,
        name,
        placeholder: htmlEl.placeholder || "",
        autocomplete: htmlEl.autocomplete || "",
        ariaLabel: el.getAttribute("aria-label") || "",
        labelText,
        selector,
        text: el.textContent?.trim() ?? ""
      };
    });
  });

  return classifyFormFields(descriptors);
}
