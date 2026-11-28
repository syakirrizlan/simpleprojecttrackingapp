// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import DOMPurify from "dompurify";
import { renderMarkdown } from "../lib/markdown";

describe("renderMarkdown", () => {
  it("runs with a working sanitiser in this test environment", () => expect(DOMPurify.isSupported).toBe(true));

  it("renders tables, code blocks and checklists", () => {
    const html = renderMarkdown("| a | b |\n|---|---|\n| 1 | 2 |\n\n```bash\nping 10.0.0.1\n```\n\n- [x] done\n- [ ] open");
    expect(html).toContain("<table>");
    expect(html).toContain("<pre><code");
    expect(html).toMatch(/<input[^>]*checked[^>]*>/);
    expect(html).toMatch(/<input[^>]*disabled/);
  });

  it("strips scripts, event handlers and javascript: links", () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\n<b onclick="x()">hi</b> [bad](javascript:alert(1)) <a href="javascript:alert(2)">a</a>');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/onclick/i);
    expect(html).not.toMatch(/javascript:/i);
  });

  it("drops images, iframes, styles and forms", () => {
    const html = renderMarkdown('![x](https://evil.example/p.png)\n\n<iframe src="https://x"></iframe><style>*{}</style><form><input type="text"></form><img src=x onerror=alert(1)>');
    expect(html).not.toMatch(/<(img|iframe|style|form)/i);
    expect(html).not.toMatch(/type="text"/);
  });

  it("drops in-page # links, which can't resolve", () => {
    const html = renderMarkdown("[see wiring](#wiring)");
    expect(html).not.toContain("href");
  });

  it("opens links in a new tab without a referrer", () => {
    const html = renderMarkdown("[docs](https://example.com/docs)");
    expect(html).toContain('href="https://example.com/docs"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
});

describe("renderMarkdown without a sanitiser", () => {
  it("falls back to escaped text instead of raw HTML", async () => {
    const { vi } = await import("vitest");
    vi.resetModules();
    vi.doMock("dompurify", () => ({ default: { isSupported: false, sanitize: (h: string) => h, addHook: () => {} } }));
    const { renderMarkdown: render } = await import("../lib/markdown");
    const html = render('<img src=x onerror="alert(1)"> **hi**');
    expect(html).toBe("<pre>&lt;img src=x onerror=&quot;alert(1)&quot;&gt; **hi**</pre>");
    vi.doUnmock("dompurify");
  });
});
