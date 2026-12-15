# osu! skin studio

A browser-only editor for osu! (lazer) skins. Nothing is uploaded; skins live in the browser's IndexedDB.

- **Import** many `.osk`/`.zip` skins, skin folders, or loose images/sounds (loose files become an "asset pack").
- **Mixer**: start from one skin and take the Interface, osu! gameplay, Cursor, Hitsounds, Menu sounds, Numbers, mania, catch or taiko parts from others. An advanced section takes single elements from any skin. Files that clash by letter case are moved under `mix/` and skin.ini is rewritten to match. The preview shows the mix live.
- **Assets**: browse by category, swap an element with the same one from another skin, replace, download, delete.
- **Recolour** (single or batch, 1x + @2x + animation frames together): replace a hue, turn blacks (including dark tints like 16,0,16) into a colour, colorize, tint or adjust. White outlines can be kept.
- **Per-column mania colours**: recolour each column's note/hold/key images and rewrite `NoteImage{i}`, `KeyImage{i}D`… for that key count.
- **Settings**: [General], [Colours], [Fonts] and every [Mania] section, plus a raw skin.ini editor. Comments, unknown keys and duplicate keys are preserved.
- **Check**: missing images referenced by skin.ini (lazer draws nothing for those), missing mania key textures, missing font digits, case clashes. Broken mania references can be fixed in one click by falling back to the skin's default images.
- **Live preview**: autoplay in osu!, osu!mania (any key count, using the [Mania] layout) and osu!catch, on a built-in demo map or your own `.osz`/`.osu` (with its music). The osu! and mania play includes 100s, 50s and misses so every judgement shows; a switch turns it into a perfect play.
- **Export** a new `.osk`.

## Develop

```
npm install
npm run dev      # http://localhost:5173
npm test         # vitest; set SKIN_TEST_DIR to a folder of .osk files to also test real skins
npm run build
```

UI components come from shadcn/ui via its CLI (`npx shadcn@latest add …`).

## Fonts

The UI uses Torus when the font files are present in `public/fonts/` (see the README there), otherwise Outfit.

## Deploy

Live at https://osuskinstudio.vercel.app (Vercel project `seantidev/osuskinstudio`). Every push to `master` on GitHub deploys to production automatically; other branches get preview URLs.

## osu! default skins

"Add skin" offers three versions of lazer's argon skin:

- **osu! argon / argon pro**: the real skin, saved the way lazer exports it: a `skin.ini` plus a
  `skininfo.json` that names `ArgonSkin` / `ArgonProSkin`. lazer draws everything itself (filling
  spinner, HUD and all). It still reads combo colours from `skin.ini` and uses any hitsounds in the
  skin's files before argon's own. Images added to it are ignored. Skins exported from lazer this
  way are recognised on import. The osu! preview draws them from lazer's own numbers, HUD included
  (`src/preview/argon.ts`); mania and catch previews use the image rebuild below.
- **osu! argon as images**: argon redrawn as normal image files (`src/lib/argon.ts`), so its parts can
  be mixed into other skins or recoloured. Shapes, sizes and colours follow lazer's source.
  Hitsounds and the score font come from [ppy/osu-resources](https://github.com/ppy/osu-resources)
  (`src/assets/defaults/`), © ppy Pty Ltd, [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
  Because lazer draws image skins the classic way, a few things differ from real argon: the spinner's
  progress arcs brighten instead of growing, and catch fruit fall back to the classic look.
