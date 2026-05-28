# TUF Firefox Enhancer

# TUFExtension

Firefox WebExtension for the Striver A2Z sheet on takeUforward.

It adds external practice badges such as `LC`, `GFG`, and `CN` in the `Practice` column for the Striver A2Z sheet.

## Install locally in Firefox

1. Open `about:debugging#/runtime/this-firefox`
2. Click `Load Temporary Add-on`
3. Select [`manifest.json`](/Users/poojan/Documents/TUF+/manifest.json)

## What it uses

This extension now uses a bundled mapping file extracted from the older public A2Z sheet mirror and aligned to the current TUF problem names.

- `leetcode` -> LeetCode badge
- `gfg` -> GeeksforGeeks badge
- `cn` -> Coding Ninjas badge

The current page payload is only used as a fallback when a row is missing from the bundled mapping.

## Files

- [`manifest.json`](/Users/poojan/Documents/TUF+/manifest.json): Firefox extension manifest
- [`content.js`](/Users/poojan/Documents/TUF+/content.js): problem data extraction + DOM enhancement
- [`content.css`](/Users/poojan/Documents/TUF+/content.css): badge styling
- [`platform-links.json`](/Users/poojan/Documents/TUF+/platform-links.json): current-name to platform-link mapping
