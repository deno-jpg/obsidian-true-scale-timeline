# True Scale Timeline

True Scale Timeline turns notes in your Obsidian vault into events on one continuous, linear time axis. The distance between events represents elapsed time: zooming out can place ancient history and the present in the same view while keeping their true relative spacing.

![True Scale Timeline window](img1.png)

## Features

- **True-scale navigation:** scroll vertically over the timeline to zoom around the pointer; use horizontal touchpad scrolling or drag to pan. On touchscreens, drag with one finger to pan and pinch with two fingers to zoom. Shift+scroll also pans horizontally.
- **Automatic event clusters:** events that are too close to distinguish at the current scale share a numbered marker. Click a cluster to zoom into its events.
- **Date ranges:** events with a start and end year appear as a shaded span with endpoint caps; exact-date events remain point markers.
- **Categories and colors:** set `timeline.category` in notes, then open **Categories** in the timeline to choose from five presets or a custom color picker. Color choices are saved in plugin settings and used for event markers, range spans, and info-card borders. Use the checkbox next to a category to hide or show all of its events.
- **Multiple timelines:** switch timelines from the toolbar. An event can belong to multiple groups and appears in each one; events without groups belong to **Main**.
- **Saved views:** save a named timeline range, zoom level, and set of pinned events, then reopen or delete it from **Saved views**. Saved views and category colors are scoped to the selected timeline. Loading a view restores its pin set; deleting one asks for confirmation. Saved views are kept in plugin settings.
- **Note-linked info cards:** cards show an event name, date, optional description, and optional image. Click an info card to open its source note in a new tab; click a marker to open its note in the current tab.
- **Pinned events:** keep an event card visible when zoomed out. Set `pinned: true` in that event's note or right-click the event marker to toggle its pin.
- **Find events:** search names and descriptions, then move through matches with the up/down buttons. Press Enter for the next result and Shift+Enter for the previous result.
- **Go to a year:** center the current timeline range on any year. Enter values such as `2024`, `3500 BC`, or `12000 AD`.
- **Keyboard navigation:** focus the timeline, then use Left/H and Right/K to move chronologically, Enter to open the selected note, `+`/`-` to zoom, Home to fit all, `0` to jump to the present, and Escape to clear selection. Hold Cmd on macOS or Ctrl on Windows/Linux while hovering an event to open Obsidian’s note preview.
- **Fit all** and **Present** navigation buttons.
- **Theme-aware layout** that follows Obsidian's colors and supports desktop and mobile layouts.

## Add an event

Add the `timeline-*` properties to the YAML frontmatter of any Markdown note. These top-level fields are editable using Obsidian Properties in Live Preview:

```yaml
---
timeline-year: -3500
timeline-title: Invention of the wheel
timeline-groups:
  - Main
  - Technology
timeline-category: Technology
timeline-pinned: false
timeline-description: Early evidence of wheeled vehicles appears in this period.
timeline-image: https://example.com/wheel.jpg
timeline-image-position: 50% 50%
---
```

The plugin continues to recognize notes using the previous nested `timeline:` format. When the plugin updates an event (for example, when you pin it), it writes the new top-level properties and removes the old nested object.

The timeline reads these fields:

| Field | Required | Description |
| --- | --- | --- |
| `timeline-year` | Yes | Start year as a number. Use negative values for BC, such as `-3500`. |
| `timeline-title` | No | Display name. Defaults to the note's filename. |
| `timeline-end-year` | No | Optional end year for a period. When present and later than `timeline-year`, the timeline shows a shaded span with endpoint caps and centers its event marker and card on the interval midpoint. |
| `timeline-description` | No | Short plain-text preview in the info card; supports a single line or YAML block scalar. |
| `timeline-image` | No | Remote image URL, vault path, or Obsidian wikilink to the image. Images are displayed in a fixed 166 × 88 px crop using `object-fit: cover`. |
| `timeline-image-position` | No | Focal position as `X% Y%`, from `0% 0%` (top left) to `100% 100%` (bottom right); defaults to `50% 50%`. |
| `timeline-pinned` | No | Set to `true` to keep the info card visible at every zoom level. |
| `timeline-groups` | No | A group name or list of group names. The event appears in every listed timeline. If omitted or empty, it belongs to **Main**. Add `Main` explicitly to include it in Main when other groups are listed. |
| `timeline-category` | No | Category name for this event. Categories are listed for the selected timeline, and their colors are configured separately in each timeline. |

Timeline groups are discovered from the `timeline-groups` values used by events. Add a new group by adding its name to one or more event notes. Click the **Timeline** label at the top left to choose a group; **Main** is always available.

An equivalent short example:

```yaml
timeline-year: 13_800_000_000
timeline-title: The Big Bang
timeline-pinned: true
timeline-description: The beginning of the universe, approximately.
```

For an exact-date event, omit `timeline-end-year`. For a period, set `timeline-year` to its start and `timeline-end-year` to its end:

```yaml
timeline-year: -300
timeline-end-year: 400
timeline-title: Roman Empire
timeline-description: Approximate span of the Roman Empire.
```

Use ordinary YAML numbers without commas for years. Negative values indicate BC; zero is displayed as `0 AD`. Very large values use scientific notation. The plugin currently treats years as numeric values and does not parse full calendar dates or uncertainty ranges.

Images can use a remote URL, a vault-relative path, or a wikilink such as `[[images/wheel.jpg]]`. Obsidian resolves local attachments relative to the event note and serves them using the vault resource path. The fixed image area standardizes card height, and `object-fit: cover` crops different aspect ratios without stretching. Set `timeline-image-position` to adjust the crop focal point.

## Install from a local build

1. Install Node.js.
2. Clone or download this project, open a terminal in its folder, and run `npm install`.
3. Run `npm run build`. This creates the production bundle `main.js`.
4. Copy `manifest.json`, `main.js`, and `styles.css` into `<your-vault>/.obsidian/plugins/true-scale-timeline/`.
5. In Obsidian, go to **Settings → Community plugins** and enable **True Scale Timeline**. If it does not appear, use **Reload plugins** from the Community plugins page or restart Obsidian.
6. Open the command palette and run **Open true scale timeline**. The first matching notes populate the timeline automatically.

For development, link this project folder directly into your vault once, then run `npm run dev` to rebuild `main.js` whenever source files change:

```sh
mkdir -p "/path/to/your-vault/.obsidian/plugins"
ln -s "/Users/deno/Dev/obsidian-timeline" "/path/to/your-vault/.obsidian/plugins/true-scale-timeline"
```

Replace `/path/to/your-vault` with your actual vault path. If a copied `true-scale-timeline` plugin folder already exists there, move it elsewhere first so the symlink can use that name. After esbuild reports a rebuild, reload the plugin in Obsidian. You can use Obsidian's **Reload app** command for the simplest refresh, or disable and re-enable the plugin. Stop the watcher with **Ctrl+C**.

## Commands

- **Open true scale timeline** opens the timeline view.
- **Add current note to timeline** adds a default event to the active note using the current year. Edit its frontmatter to set the historical year and other fields.

## Troubleshooting

- **No events appear:** check that each event is inside a note's YAML frontmatter and that `timeline.year` is numeric. Then use **Fit all**.
- **A card has no image:** check that `timeline-image` points to a reachable URL or a file in the vault.
- **Events overlap in the wide view:** this is expected at extreme scales. The numbered cluster represents nearby events; click it to zoom in.
- **Changes to source code do not appear:** rebuild with `npm run build` (or use `npm run dev`) and reload the plugin.

## Development

The plugin uses Obsidian's TypeScript API, a custom workspace view, Canvas for the axis and marks, and note frontmatter as its event store. The view listens for metadata and vault changes so note edits refresh event data. Plugin settings and workspace state are managed by Obsidian.
