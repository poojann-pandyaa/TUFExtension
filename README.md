# TUF Firefox Enhancer

Firefox WebExtension for the Striver A2Z sheet on takeUforward.

It adds external practice badges such as `LC`, `GFG`, and `CN` in the `Practice` column for the Striver A2Z sheet.

## Install locally in Firefox

1. Open `about:debugging#/runtime/this-firefox`
2. Click `Load Temporary Add-on`
3. Select [`manifest.json`](/Users/poojan/Documents/TUF+/manifest.json)

## What it uses

This extension now uses a bundled CSV mapping that is meant to be edited by hand.

- `sheet_order` -> exact row order on the live Striver sheet
- `problem_name` -> exact TUF row title
- `leetcode` -> LeetCode URL
- `gfg` -> GeeksforGeeks URL
- `cn` -> Coding Ninjas URL
- `custom_links` -> optional `Label|URL;Label|URL` entries for any other platforms

The current page payload is only used as a fallback when a row is missing from the bundled mapping.

To update links manually, open [`platform-links.csv`](/Users/poojan/Documents/TUF+/platform-links.csv) in Excel, Google Sheets, or a text editor, keep `sheet_order` and `problem_name` unchanged, and fill any link columns you need.

## Files

- [`manifest.json`](/Users/poojan/Documents/TUF+/manifest.json): Firefox extension manifest
- [`content.js`](/Users/poojan/Documents/TUF+/content.js): problem data extraction + DOM enhancement
- [`content.css`](/Users/poojan/Documents/TUF+/content.css): badge styling
- [`platform-links.csv`](/Users/poojan/Documents/TUF+/platform-links.csv): editable mapping sheet

## CSV Format

Example row:

```csv
sheet_order,problem_name,leetcode,gfg,cn,custom_links,notes
42,Combination Sum,https://leetcode.com/problems/combination-sum/,,,CodeChef|https://www.codechef.com/problems/COMBSUM,Use this for alternate platforms
```
