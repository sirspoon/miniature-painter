# Paint colours from The Army Painter's posters (v7.8)

How `js/paints-tap.js` was made, so it can be redone when the posters change. The posters are the PDFs on
thearmypainter.com → Downloads (the page is behind a browser check: open it in a browser, or with Playwright).

1. Speedpaint 2.0: `A3_Speedpaint_2.0_All_Colours_Poster_web.pdf` is one picture. `pdfimages -j <pdf> spimg`, then
   `python3 speedpaint.py spimg-000.jpg sp.json sp_check.jpg`. Each paint's swatch is a cube; the script samples its
   top, left and right faces at fixed grid positions (names typed in from the poster; check `sp_check.jpg`: the
   magenta squares must sit inside the faces). The poster's "Tidal Navy" is "Tidal Wave" in the shop.
2. Warpaints Fanatic: `A3_All_Warpaints_Fanatic_Poster.pdf` has real text. `pdftotext -bbox <pdf> fan.html`,
   `pdftoppm -r 150 -png <pdf> fanH`, then `python3 fanatic.py fan.html fanH-1.png fan.json fan_check.png`: words are
   grouped into one name per hexagon and the colour is sampled above and below the name.
3. `python3 make-js.py` (in the folder with sp.json and fan.json) writes `paints-tap.js`: the Fanatic rows by height
   on the poster (effects 591, metallics 643, washes 695), Speedpaints' three colours sorted by lightness
   (middle = base, darkest = shade, lightest = highlight).
