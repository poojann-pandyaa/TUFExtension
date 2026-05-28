(function () {
  "use strict";

  const INJECTED_ATTR = "data-tuf-firefox-enhancer";
  const PRACTICE_CELL_SELECTOR = "td:nth-child(6)";
  const PROBLEM_LINK_SELECTOR = "td:nth-child(2) a[href]";
  const ROW_SELECTOR = "tbody tr";
  const SCRIPT_TEXT_SELECTOR = "script";
  const MISSING_RECORD = Symbol("missing-record");

  const runtimeApi = globalThis.browser || globalThis.chrome;

  let observer = null;
  let refreshQueued = false;
  let staticLinksByName = new Map();
  let currentPageLinksByName = new Map();
  let scriptWindows = [];
  let lastDataFingerprint = "";
  let staticMappingReady = loadStaticMapping();

  function normalizeText(value) {
    return (value || "")
      .replace(/\s+/g, " ")
      .replace(/\u00a0/g, " ")
      .trim()
      .toLowerCase();
  }

  function decodeEmbeddedValue(rawValue) {
    if (!rawValue || rawValue === "$undefined") {
      return null;
    }

    return rawValue.replace(/\\u0026/g, "&").trim();
  }

  function createStaticLinksMap(items) {
    const map = new Map();

    for (const item of items) {
      const normalized = normalizeText(item.problemName);

      if (!normalized || !item.links) {
        continue;
      }

      map.set(normalized, item.links);
    }

    return map;
  }

  async function loadStaticMapping() {
    try {
      const response = await fetch(runtimeApi.runtime.getURL("platform-links.json"));

      if (!response.ok) {
        throw new Error(`Failed to load mapping: ${response.status}`);
      }

      const items = await response.json();
      staticLinksByName = createStaticLinksMap(items);
    } catch (error) {
      console.error("TUF Firefox Enhancer: unable to load static mapping", error);
      staticLinksByName = new Map();
    }
  }

  function getScriptFingerprint() {
    return Array.from(document.querySelectorAll(SCRIPT_TEXT_SELECTOR))
      .map((script) => script.textContent || "")
      .find((text) => text.includes('problem_name\\\\\\":\\\\\\\"')) || "";
  }

  function buildScriptWindows() {
    const scripts = Array.from(document.querySelectorAll(SCRIPT_TEXT_SELECTOR))
      .map((script) => script.textContent || "")
      .filter(Boolean);

    scriptWindows = scripts.map((scriptText, index) => ({
      text: `${scripts[index - 1] || ""}${scriptText}${scripts[index + 1] || ""}`
    }));
  }

  function refreshCurrentPageDataIfNeeded() {
    const currentFingerprint = getScriptFingerprint();

    if (!currentFingerprint || currentFingerprint === lastDataFingerprint) {
      return;
    }

    lastDataFingerprint = currentFingerprint;
    currentPageLinksByName = new Map();
    buildScriptWindows();
  }

  function extractField(recordText, fieldName) {
    const marker = `${fieldName}\\":\\"`;
    const start = recordText.indexOf(marker);

    if (start === -1) {
      return null;
    }

    const valueStart = start + marker.length;
    const valueEnd = recordText.indexOf('\\"', valueStart);

    if (valueEnd === -1) {
      return null;
    }

    return decodeEmbeddedValue(recordText.slice(valueStart, valueEnd));
  }

  function extractCurrentPageLinks(problemName) {
    const titleIndexKey = normalizeText(problemName);

    if (currentPageLinksByName.has(titleIndexKey)) {
      const cached = currentPageLinksByName.get(titleIndexKey);
      return cached === MISSING_RECORD ? null : cached;
    }

    for (const scriptWindow of scriptWindows) {
      const titleIndex = scriptWindow.text.indexOf(problemName);

      if (titleIndex === -1) {
        continue;
      }

      const recordStart = scriptWindow.text.lastIndexOf("problem_id", titleIndex);
      const recordEnd = scriptWindow.text.indexOf("problem_id", titleIndex + problemName.length);
      const recordText = scriptWindow.text.slice(
        recordStart === -1 ? Math.max(0, titleIndex - 120) : recordStart,
        recordEnd === -1 ? titleIndex + 1800 : recordEnd
      );

      const resolvedName = extractField(recordText, "problem_name") || problemName;

      if (normalizeText(resolvedName) !== titleIndexKey) {
        continue;
      }

      const links = {
        leetcode: extractField(recordText, "leetcode"),
        external: extractField(recordText, "link")
      };

      currentPageLinksByName.set(titleIndexKey, links);
      return links;
    }

    currentPageLinksByName.set(titleIndexKey, MISSING_RECORD);
    return null;
  }

  function getProblemLinks(problemName) {
    const normalized = normalizeText(problemName);
    const staticLinks = staticLinksByName.get(normalized);

    if (staticLinks) {
      return staticLinks;
    }

    return extractCurrentPageLinks(problemName);
  }

  function createBadge(platformKey, url) {
    const anchor = document.createElement("a");
    anchor.className = `tufx-link-badge tufx-link-badge--${platformKey}`;
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noreferrer";

    const labelMap = {
      leetcode: "LC",
      gfg: "GFG",
      cn: "CN",
      external: "EXT"
    };

    const titleMap = {
      leetcode: "Open on LeetCode",
      gfg: "Open on GeeksforGeeks",
      cn: "Open on Coding Ninjas",
      external: "Open external practice link"
    };

    anchor.textContent = labelMap[platformKey] || platformKey.toUpperCase();
    anchor.title = titleMap[platformKey] || "Open practice link";
    anchor.setAttribute("aria-label", anchor.title);
    return anchor;
  }

  function createBadgeRow(links) {
    const wrapper = document.createElement("span");
    wrapper.className = "tufx-link-list";
    wrapper.setAttribute(INJECTED_ATTR, "true");

    for (const key of ["gfg", "cn", "leetcode", "external"]) {
      if (!links[key]) {
        continue;
      }

      wrapper.appendChild(createBadge(key, links[key]));
    }

    return wrapper;
  }

  function replacePracticePlaceholder(row, links) {
    const practiceCell = row.querySelector(PRACTICE_CELL_SELECTOR);

    if (!practiceCell || practiceCell.querySelector(`[${INJECTED_ATTR}]`)) {
      return;
    }

    const visibleLinks = ["gfg", "cn", "leetcode", "external"].filter((key) => links[key]);

    if (visibleLinks.length === 0) {
      return;
    }

    const contentHost = practiceCell.querySelector("div") || practiceCell;
    contentHost.textContent = "";
    contentHost.appendChild(createBadgeRow(links));
  }

  function enhanceRow(row) {
    if (row.hasAttribute(INJECTED_ATTR)) {
      return;
    }

    const problemAnchor = row.querySelector(PROBLEM_LINK_SELECTOR);

    if (!problemAnchor) {
      return;
    }

    const links = getProblemLinks(problemAnchor.textContent);

    if (!links) {
      row.setAttribute(INJECTED_ATTR, "skipped");
      return;
    }

    replacePracticePlaceholder(row, links);
    row.setAttribute(INJECTED_ATTR, "done");
  }

  async function enhanceVisibleRows() {
    await staticMappingReady;
    refreshCurrentPageDataIfNeeded();

    for (const row of document.querySelectorAll(ROW_SELECTOR)) {
      enhanceRow(row);
    }
  }

  function queueRefresh() {
    if (refreshQueued) {
      return;
    }

    refreshQueued = true;
    window.requestAnimationFrame(() => {
      refreshQueued = false;
      void enhanceVisibleRows();
    });
  }

  function startObserver() {
    if (observer) {
      return;
    }

    observer = new MutationObserver(() => {
      queueRefresh();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  function init() {
    queueRefresh();
    startObserver();
    window.addEventListener("load", queueRefresh, { once: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
