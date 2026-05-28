(function () {
  "use strict";

  const INJECTED_ATTR = "data-tuf-firefox-enhancer";
  const PRACTICE_CELL_SELECTOR = "td:nth-child(6)";
  const PROBLEM_LINK_SELECTOR = "td:nth-child(2) a[href]";
  const ROW_SELECTOR = "tbody tr";
  const SCRIPT_TEXT_SELECTOR = "script";
  const MISSING_RECORD = Symbol("missing-record");
  const STATIC_MAPPING_RESOURCE = "platform-links.csv";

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

  function parseCsv(text) {
    const rows = [];
    const normalized = String(text || "").replace(/^\uFEFF/, "");
    let currentRow = [];
    let currentField = "";
    let inQuotes = false;

    for (let index = 0; index < normalized.length; index += 1) {
      const character = normalized[index];
      const nextCharacter = normalized[index + 1];

      if (inQuotes) {
        if (character === '"') {
          if (nextCharacter === '"') {
            currentField += '"';
            index += 1;
          } else {
            inQuotes = false;
          }
        } else {
          currentField += character;
        }
        continue;
      }

      if (character === '"') {
        inQuotes = true;
        continue;
      }

      if (character === ",") {
        currentRow.push(currentField);
        currentField = "";
        continue;
      }

      if (character === "\r") {
        continue;
      }

      if (character === "\n") {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
        continue;
      }

      currentField += character;
    }

    currentRow.push(currentField);
    rows.push(currentRow);

    return rows.filter((row) => row.some((value) => value.trim() !== ""));
  }

  function csvRowsToObjects(text) {
    const rows = parseCsv(text);

    if (rows.length === 0) {
      return [];
    }

    const headers = rows[0].map((value) => normalizeText(value));

    return rows.slice(1).map((row) => {
      const entry = {};
      headers.forEach((header, index) => {
        entry[header] = (row[index] || "").trim();
      });
      return entry;
    });
  }

  function parseCustomLinks(rawValue) {
    const value = (rawValue || "").trim();

    if (!value) {
      return [];
    }

    return value
      .split(/\s*;\s*/g)
      .map((segment) => segment.trim())
      .filter(Boolean)
      .map((segment) => {
        const separatorIndex = segment.indexOf("|");

        if (separatorIndex === -1) {
          return null;
        }

        const label = segment.slice(0, separatorIndex).trim();
        const url = segment.slice(separatorIndex + 1).trim();

        if (!label || !url) {
          return null;
        }

        return {
          key: "custom",
          label,
          title: `Open ${label}`,
          url
        };
      })
      .filter(Boolean);
  }

  function rowToLinks(row) {
    const customLinks = parseCustomLinks(row.custom_links);
    const links = {
      leetcode: row.leetcode || "",
      gfg: row.gfg || "",
      cn: row.cn || "",
      customLinks
    };

    return links;
  }

  function createStaticLinksMap(items) {
    const map = new Map();

    for (const item of items) {
      const normalized = normalizeText(item.problem_name);

      if (!normalized) {
        continue;
      }

      const links = rowToLinks(item);

      if (!links.leetcode && !links.gfg && !links.cn && links.customLinks.length === 0) {
        continue;
      }

      map.set(normalized, links);
    }

    return map;
  }

  async function loadStaticMapping() {
    try {
      const response = await fetch(runtimeApi.runtime.getURL(STATIC_MAPPING_RESOURCE));

      if (!response.ok) {
        throw new Error(`Failed to load mapping: ${response.status}`);
      }

      const items = csvRowsToObjects(await response.text());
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
        customLinks: []
      };

      const externalLink = extractField(recordText, "link");

      if (externalLink) {
        links.customLinks.push({
          key: "custom",
          label: "EXT",
          title: "Open external practice link",
          url: externalLink
        });
      }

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
      cn: "CN"
    };

    const titleMap = {
      leetcode: "Open on LeetCode",
      gfg: "Open on GeeksforGeeks",
      cn: "Open on Coding Ninjas"
    };

    anchor.textContent = labelMap[platformKey] || platformKey.toUpperCase();
    anchor.title = titleMap[platformKey] || "Open practice link";
    anchor.setAttribute("aria-label", anchor.title);
    return anchor;
  }

  function createCustomBadge(link) {
    const anchor = document.createElement("a");
    anchor.className = "tufx-link-badge tufx-link-badge--custom";
    anchor.href = link.url;
    anchor.target = "_blank";
    anchor.rel = "noreferrer";
    anchor.textContent = link.label;
    anchor.title = link.title || `Open ${link.label}`;
    anchor.setAttribute("aria-label", anchor.title);
    return anchor;
  }

  function createBadgeRow(links) {
    const wrapper = document.createElement("span");
    wrapper.className = "tufx-link-list";
    wrapper.setAttribute(INJECTED_ATTR, "true");

    for (const key of ["gfg", "cn", "leetcode"]) {
      if (!links[key]) {
        continue;
      }

      wrapper.appendChild(createBadge(key, links[key]));
    }

    for (const link of links.customLinks || []) {
      wrapper.appendChild(createCustomBadge(link));
    }

    return wrapper;
  }

  function replacePracticePlaceholder(row, links) {
    const practiceCell = row.querySelector(PRACTICE_CELL_SELECTOR);

    if (!practiceCell || practiceCell.querySelector(`[${INJECTED_ATTR}]`)) {
      return;
    }

    const visibleLinks = ["gfg", "cn", "leetcode"].filter((key) => links[key]);

    if (visibleLinks.length === 0 && (links.customLinks || []).length === 0) {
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
